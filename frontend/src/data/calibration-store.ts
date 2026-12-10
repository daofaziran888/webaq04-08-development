/**
 * 校准复查本地持久化层
 *
 * 三类数据各自独立落盘在 localStorage：
 * - calibration-credentials：每笔测量按登记编号登记的「当日所用校准凭据」关联；
 * - calibration-reviews：按原登记编号聚合的复查用例（接手 / 复测 / 历史）；
 * - calibration-corrections：补校员对仪器当前校准记录的更正审计。
 *
 * 与通用 entries（fiber-patrol-desk:entries）分离：测试工作台受理接手后即落盘，
 * 即使仪器台账投影尚未刷新或页面随即关闭，重开仍能按原登记号核对原接手与凭据快照。
 * 跨标签页通过 storage 事件 + 订阅者总线实时刷新；并发接手用 Web Locks 串行化
 * 「读—判—写」并由领域 reducer 做 CAS 归并，保证只有一条有效接手。
 */

import { listRows, saveRows, storageKey as entriesStorageKey } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  appendCorrectionEvent,
  buildDeviceBoard,
  claimTakeoverCase,
  confirmRetestCase,
  createReviewCase,
  resolveCredential,
  todayStamp,
  type CalibrationCorrection,
  type ClaimResult,
  type CredentialAssignment,
  type ReviewCase,
  type RetestInput,
} from '@/domain/calibration'
import { SCENARIO } from '@/domain/calibration'

const CREDENTIALS_KEY = 'fiber-patrol-desk:calibration-credentials-v1'
const REVIEWS_KEY = 'fiber-patrol-desk:calibration-reviews-v1'
const CORRECTIONS_KEY = 'fiber-patrol-desk:calibration-corrections-v1'
export const CALIBRATION_CHANGE_EVENT = 'fiber-calibration:change'

type AssignmentsMap = Record<string, CredentialAssignment>
type ReviewsMap = Record<string, ReviewCase>
type CorrectionsMap = Record<string, CalibrationCorrection[]>

function localStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  } catch {
    return null
  }
  return null
}

function readMap<T>(key: string): Record<string, T> {
  const store = localStorage()
  if (!store) return {}
  try {
    const raw = store.getItem(key)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, T>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeMap<T>(key: string, map: Record<string, T>): void {
  const store = localStorage()
  if (!store) return
  store.setItem(key, JSON.stringify(map))
  emitChange(key)
}

// ------------------------------------------------------------
// 订阅（同标签页写入即时通知；跨标签页 storage 事件通知）
// ------------------------------------------------------------

const subscribers = new Set<() => void>()
let crossTabBound = false

function emitChange(_key?: string): void {
  subscribers.forEach((fn) => {
    try {
      fn()
    } catch {
      /* 单个订阅者失败不影响落盘与其他订阅者 */
    }
  })
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CALIBRATION_CHANGE_EVENT, { detail: { key: _key } }))
  }
}

function bindCrossTab(): void {
  if (crossTabBound || typeof window === 'undefined') return
  crossTabBound = true
  window.addEventListener('storage', (event) => {
    if (event.key === CREDENTIALS_KEY || event.key === REVIEWS_KEY || event.key === CORRECTIONS_KEY) {
      emitChange(event.key ?? undefined)
    }
    // 仪器台账 entries 在另页被补校更正时，本地缓存需失效（local-store 自身也有监听）。
    if (event.key === entriesStorageKey()) emitChange(entriesStorageKey())
  })
}

/** 订阅校准数据变化，返回取消订阅函数。 */
export function subscribeCalibration(listener: () => void): () => void {
  bindCrossTab()
  subscribers.add(listener)
  return () => {
    subscribers.delete(listener)
  }
}

// ------------------------------------------------------------
// 凭据登记
// ------------------------------------------------------------

export function listCredentialAssignments(): AssignmentsMap {
  return readMap<CredentialAssignment>(CREDENTIALS_KEY)
}

export function getCredentialAssignment(regNo: string): CredentialAssignment | null {
  return listCredentialAssignments()[regNo] ?? null
}

export interface RegisterCredentialInput {
  regNo: string
  credentialCode: string
  registeredBy?: string
  /** 可选：手工补全有效期（自由输入凭据时使用） */
  calibrationDate?: string
  validUntil?: string
}

/**
 * 台账员按登记编号登记某笔测量当日使用的校准凭据。
 * 同时把凭据号投影到 OT 台账行的「校准凭据」列，便于通用表格核对。
 */
export function registerCredential(input: RegisterCredentialInput): { ok: boolean; message: string; assignment?: CredentialAssignment } {
  const regNo = input.regNo.trim()
  const code = input.credentialCode.trim()
  if (!regNo) return { ok: false, message: '缺少测量登记编号' }
  if (!code) return { ok: false, message: `请填写 ${regNo} 使用的校准凭据` }

  const deviceRows = listRows('device')
  const otRows = listRows('ot')
  const otRow = otRows.find((row) => String(row['登记编号'] ?? '').trim() === regNo)
  const deviceNo = String(otRow?.['仪器编号'] ?? SCENARIO.deviceNo).trim() || SCENARIO.deviceNo
  const credential = resolveCredential(code, deviceNo, deviceRows)

  const assignment: CredentialAssignment = {
    regNo,
    credentialCode: code,
    credentialTitle: credential.title,
    calibrationDate: input.calibrationDate?.trim() || credential.calibrationDate,
    validUntil: input.validUntil?.trim() || credential.validUntil,
    registeredAt: todayStamp(),
    registeredBy: input.registeredBy?.trim() || '台账员',
  }

  const map = listCredentialAssignments()
  map[regNo] = assignment
  writeMap(CREDENTIALS_KEY, map)

  // 投影到 OT 行（不改变其业务状态）。
  if (otRow) {
    const nextOt = otRows.map((row) =>
      Number(row.id) === Number(otRow.id) ? { ...row, 校准凭据: code } : row,
    )
    saveRows('ot', nextOt)
  }

  // 若复查已存在（重开/补登记场景），追加审计事件，但快照保持发起时凭据不变。
  const reviews = listReviews()
  const review = reviews[regNo]
  if (review) {
    review.events = [
      ...review.events,
      {
        at: assignment.registeredAt,
        type: 'credential-registered' as const,
        actor: assignment.registeredBy,
        message: `台账员补登 ${regNo} 的校准凭据 ${code}；复查快照仍为 ${review.snapshot.credentialCode}。`,
      },
    ]
    reviews[regNo] = review
    writeMap(REVIEWS_KEY, reviews)
  }

  return { ok: true, message: `已登记 ${regNo} 使用校准凭据 ${code}`, assignment }
}

// ------------------------------------------------------------
// 复查用例
// ------------------------------------------------------------

export function listReviews(): ReviewsMap {
  return readMap<ReviewCase>(REVIEWS_KEY)
}

export function getReview(regNo: string): ReviewCase | null {
  return listReviews()[regNo] ?? null
}

/** 基于当前台账 + 凭据登记构建 EQ-18 看板（视图层使用）。 */
export function buildCalibrationBoard(deviceNo: string = SCENARIO.deviceNo) {
  return buildDeviceBoard(deviceNo, listRows('ot'), listRows('device'), listCredentialAssignments())
}

export interface CreateReviewResult {
  ok: boolean
  message: string
  review?: ReviewCase
  duplicated?: boolean
}

/** 台账员发起复查：仅当登记凭据在测量当日过期时才生成复查待办。 */
export function createReview(regNo: string, createdBy?: string): CreateReviewResult {
  const key = regNo.trim()
  const existing = getReview(key)
  if (existing) {
    return { ok: true, message: `${key} 的复查已存在，按原登记编号继续`, review: existing, duplicated: true }
  }
  const board = buildCalibrationBoard(SCENARIO.deviceNo)
  const card = board.cards.find((item) => item.regNo === key)
  if (!card) return { ok: false, message: `没有找到登记编号为 ${key} 的光时域测试` }
  if (card.registrationRequired || !card.assignment) {
    return { ok: false, message: `请先按登记编号登记 ${key} 测量当日使用的校准凭据` }
  }
  if (!card.needsReview) {
    return { ok: false, message: `${key} 测量当日使用的凭据有效，判定合规，无需复查` }
  }
  const review = createReviewCase(card, todayStamp(), createdBy || '台账员')
  const reviews = listReviews()
  reviews[key] = review
  writeMap(REVIEWS_KEY, reviews)
  return { ok: true, message: `已为 ${key} 生成光时域测试工作台复查待办`, review }
}

/**
 * 测试员凭原登记编号接手。跨标签页并发由 Web Locks 串行化，
 * 锁内重新读取最新用例并走 CAS reducer，保证只留一条有效接手。
 */
export async function claimReview(regNo: string, tester: string): Promise<ClaimResult> {
  const key = regNo.trim()
  const name = tester.trim()
  if (!name) {
    return { case: null as unknown as ReviewCase, accepted: false, message: '请输入接手测试员姓名' }
  }

  const run = (): ClaimResult => {
    const reviews = listReviews()
    const current = reviews[key]
    if (!current) {
      return { case: null as unknown as ReviewCase, accepted: false, message: `未找到 ${key} 的复查待办，请先由台账员发起复查` }
    }
    const result = claimTakeoverCase(current, name, todayStamp())
    if (result.case !== current) {
      reviews[key] = result.case
      writeMap(REVIEWS_KEY, reviews)
    }
    return result
  }

  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request(`fiber-desk-takeover-${key}`, () => Promise.resolve(run()))
  }
  return run()
}

/** 测试员继续复查并提交复测确认。 */
export function submitRetest(regNo: string, input: RetestInput): { ok: boolean; message: string; review?: ReviewCase } {
  const key = regNo.trim()
  const reviews = listReviews()
  const current = reviews[key]
  if (!current) return { ok: false, message: `未找到 ${key} 的复查用例` }
  if (!current.takeover) return { ok: false, message: '请先由测试员接手该复查' }
  const next = confirmRetestCase(current, input, todayStamp())
  reviews[key] = next
  writeMap(REVIEWS_KEY, reviews)
  return { ok: true, message: `${key} 复测已确认，历史复测按原登记编号留存`, review: next }
}

// ------------------------------------------------------------
// 仪器当前校准记录更正（补校员另页操作）
// ------------------------------------------------------------

export interface CorrectCalibrationInput {
  deviceNo: string
  calibrationDate: string
  credentialCode: string
  validUntil?: string
  actor?: string
  note?: string
}

export function listCorrections(deviceNo?: string): CalibrationCorrection[] {
  const map = readMap<CalibrationCorrection[]>(CORRECTIONS_KEY)
  if (deviceNo) return map[deviceNo] ?? []
  return Object.values(map).flat()
}

/**
 * 补校员更正仪器当前校准记录（更新 device 台账行）。
 * 已存在的复查快照凭据不被改写，只追加审计事件。
 */
export function correctDeviceCalibration(input: CorrectCalibrationInput): { ok: boolean; message: string } {
  const deviceNo = input.deviceNo.trim()
  const code = input.credentialCode.trim()
  const date = input.calibrationDate.trim()
  if (!deviceNo) return { ok: false, message: '缺少仪器编号' }
  if (!code || !date) return { ok: false, message: '请填写补校后的校准日期与校准凭据' }

  const deviceRows = listRows('device')
  const index = deviceRows.findIndex(
    (row) => String(row['仪器编号'] ?? '').trim() === deviceNo || String(row['登记编号'] ?? '').trim() === deviceNo,
  )
  if (index < 0) return { ok: false, message: `仪器台账中没有 ${deviceNo}` }

  const before: Record<string, string> = {
    校准日期: String(deviceRows[index]['校准日期'] ?? ''),
    校准凭据: String(deviceRows[index]['校准凭据'] ?? ''),
    校准有效期至: String(deviceRows[index]['校准有效期至'] ?? ''),
  }
  const after: Record<string, string> = {
    校准日期: date,
    校准凭据: code,
    校准有效期至: input.validUntil?.trim() || '',
  }

  const nextRows = [...deviceRows]
  nextRows[index] = {
    ...nextRows[index],
    校准日期: after['校准日期'],
    校准凭据: after['校准凭据'],
    校准有效期至: after['校准有效期至'],
    abnormal: false,
  }
  saveRows('device', nextRows)

  const correction: CalibrationCorrection = {
    deviceNo,
    at: todayStamp(),
    actor: input.actor?.trim() || '补校员',
    before,
    after,
    note: input.note?.trim() || '12月8日补办校准后更正当前校准记录',
  }
  const corrections = readMap<CalibrationCorrection[]>(CORRECTIONS_KEY)
  corrections[deviceNo] = [...(corrections[deviceNo] ?? []), correction]
  writeMap(CORRECTIONS_KEY, corrections)

  // 给该仪器名下所有复查追加更正审计事件（快照不动）。
  const reviews = listReviews()
  let touched = false
  for (const reg of Object.keys(reviews)) {
    if (reviews[reg].deviceNo === deviceNo) {
      reviews[reg] = appendCorrectionEvent(reviews[reg], { credentialCode: code, calibrationDate: date }, correction.at, correction.actor)
      touched = true
    }
  }
  if (touched) writeMap(REVIEWS_KEY, reviews)

  return { ok: true, message: `${deviceNo} 当前校准记录已更正为 ${code}（${date}）` }
}

/** 清空校准场景的全部本地数据（测试/演示重置用；不动 entries 台账）。 */
export function resetCalibrationData(): void {
  const store = localStorage()
  if (!store) return
  store.removeItem(CREDENTIALS_KEY)
  store.removeItem(REVIEWS_KEY)
  store.removeItem(CORRECTIONS_KEY)
  emitChange('reset')
}

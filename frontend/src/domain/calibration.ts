/**
 * 仪器校准 → 光时域测试 复查领域服务
 *
 * 核心业务规则（现场校准区场景）：
 * 1. 校准区看板按「校准批次/校准凭据」分组，列出受哪次校准影响的测量。
 * 2. 某笔测量是否需要复查，取决于【测量当日】它登记使用的校准凭据是否在有效期内
 *    —— 凭据快照在登记/发起复查时固化，之后仪器当前校准记录被补校更正，
 *    也不得改写这笔测量当时使用的旧凭据。
 * 3. 只有「测量当日使用过期凭据」的批次（OT-18A / 2026-12-06 / 旧凭据）
 *    才生成光时域测试工作台复查待办；补校后使用新凭据的 OT-18B（2026-12-09）
 *    判定合规，无需复查，其原始读数仍可按登记编号查验。
 * 4. 复查按原登记编号聚合；多个测试员并发接手时，CAS 归并只保留一条有效接手，
 *    重开页面不会产生第二笔接手；已确认的历史复测始终可按原登记编号查到。
 */

import type { EntryRow } from '@/data/types'
import {
  EQ18_NEW_CREDENTIAL,
  EQ18_OLD_CREDENTIAL,
  EQ18_NO,
  OT_18A_NO,
  OT_18B_NO,
} from '@/data/seed'

// ------------------------------------------------------------
// 场景常量（与现场台账演示数据一致）
// ------------------------------------------------------------

export const SCENARIO = {
  deviceNo: EQ18_NO,
  otA: OT_18A_NO,
  otB: OT_18B_NO,
  measureDateA: '2026-12-06',
  measureDateB: '2026-12-09',
  supplementalDate: '2026-12-08',
  oldCredentialCode: EQ18_OLD_CREDENTIAL,
  newCredentialCode: EQ18_NEW_CREDENTIAL,
} as const

export type CredentialValidity = 'valid' | 'expired' | 'not-issued' | 'unknown'

export interface CalibrationCredential {
  code: string
  deviceNo: string
  /** 校准/签发日期 YYYY-MM-DD */
  calibrationDate: string
  /** 有效期至 YYYY-MM-DD */
  validUntil: string
  title: string
  tone: 'expired' | 'supplemental' | 'normal'
}

/** EQ-18 的两次校准凭据：2025-11-20 原始校准（2026-11-20 到期）与 2026-12-08 补校。 */
export const EQ18_CREDENTIALS: CalibrationCredential[] = [
  {
    code: EQ18_OLD_CREDENTIAL,
    deviceNo: EQ18_NO,
    calibrationDate: '2025-11-20',
    validUntil: '2026-11-20',
    title: 'EQ-18 原始校准 · 旧凭据（2025-11-20 校准，有效期至 2026-11-20，已过期）',
    tone: 'expired',
  },
  {
    code: EQ18_NEW_CREDENTIAL,
    deviceNo: EQ18_NO,
    calibrationDate: '2026-12-08',
    validUntil: '2027-12-08',
    title: 'EQ-18 12月8日补办校准 · 新凭据（2026-12-08 补校，有效期至 2027-12-08）',
    tone: 'supplemental',
  },
]

// ------------------------------------------------------------
// 日期与凭据有效性
// ------------------------------------------------------------

/** 把 YYYY-MM-DD 安全解析为 UTC 毫秒；非法输入返回 NaN。 */
export function dayMs(value: string | undefined | null): number {
  if (!value) return Number.NaN
  const text = String(value).trim().slice(0, 10)
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text)
  if (!match) return Number.NaN
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

export function isValidDay(value: string | undefined | null): boolean {
  return !Number.isNaN(dayMs(value))
}

/**
 * 判定某凭据在测量当日是否有效：
 * - 测量日晚于有效期至 → expired（使用了过期凭据）
 * - 测量日早于校准/签发日 → not-issued
 * - 其余 → valid
 * - 日期缺失 → unknown（登记时需补全凭据日期才能判定）
 */
export function evaluateCredentialAtDate(
  credential: Pick<CalibrationCredential, 'calibrationDate' | 'validUntil'> | undefined | null,
  measureDate: string | undefined | null,
): CredentialValidity {
  const at = dayMs(measureDate)
  if (Number.isNaN(at)) return 'unknown'
  if (!credential) return 'unknown'
  const until = dayMs(credential.validUntil)
  const issued = dayMs(credential.calibrationDate)
  if (!Number.isNaN(until) && at > until) return 'expired'
  if (!Number.isNaN(issued) && at < issued) return 'not-issued'
  if (Number.isNaN(until) && Number.isNaN(issued)) return 'unknown'
  return 'valid'
}

export function validityText(state: CredentialValidity): string {
  switch (state) {
    case 'expired':
      return '测量当日凭据已过期'
    case 'valid':
      return '测量当日凭据有效'
    case 'not-issued':
      return '测量当日该凭据尚未签发'
    default:
      return '凭据有效期待核对'
  }
}

export function todayStamp(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function todayDay(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// ------------------------------------------------------------
// 行字段容错读取（演示数据 / 外部注入数据都能识别）
// ------------------------------------------------------------

export function pickField(row: EntryRow | undefined | null, keys: string[]): string {
  if (!row) return ''
  for (const key of keys) {
    const value = row[key]
    if (value !== undefined && value !== null && String(value).trim() !== '') return String(value).trim()
  }
  return ''
}

export const REG_NO_KEYS = ['登记编号', '测量登记编号', '编号']
export const MEASURE_DATE_KEYS = ['测试日期', '测量日期', '测试时间', '测量时间', '测试日期时间']
export const DEVICE_NO_KEYS = ['仪器编号', '设备编号', '仪器号', '仪器']
export const CREDENTIAL_KEYS = ['校准凭据', '校准凭据编号', '凭据编号', '校准证书号', '校准证书']
export const SEGMENT_KEYS = ['区段编号', '区段', '测试区段']
export const WAVELENGTH_KEYS = ['测试波长', '波长']
export const ATTENUATION_KEYS = ['衰减值', '衰减', '衰减读数']

export function regNoOf(row: EntryRow): string {
  return pickField(row, REG_NO_KEYS)
}

export function measureDateOf(row: EntryRow): string {
  return pickField(row, MEASURE_DATE_KEYS).slice(0, 10)
}

export function deviceNoOf(row: EntryRow): string {
  return pickField(row, DEVICE_NO_KEYS)
}

export function credentialCodeOfRow(row: EntryRow): string {
  return pickField(row, CREDENTIAL_KEYS)
}

/** 按原登记编号查找光时域测试记录（兼容编号写在区段编号列的旧演示数据）。 */
export function findOtRowByReg(otRows: EntryRow[], regNo: string): EntryRow | undefined {
  const key = regNo.trim()
  return (
    otRows.find((row) => regNoOf(row) === key) ||
    otRows.find((row) => pickField(row, ['登记编号', '区段编号', '编号']) === key)
  )
}

export function findDeviceByNo(deviceRows: EntryRow[], deviceNo: string): EntryRow | undefined {
  const key = deviceNo.trim()
  return (
    deviceRows.find((row) => pickField(row, DEVICE_NO_KEYS) === key) ||
    deviceRows.find((row) => pickField(row, ['登记编号']) === key)
  )
}

/** 汇总某台仪器已知的校准凭据目录：场景内置 + 台账行上登记的凭据。 */
export function credentialCatalogForDevice(
  deviceNo: string,
  deviceRows: EntryRow[] = [],
): CalibrationCredential[] {
  const catalog = EQ18_CREDENTIALS.filter((c) => c.deviceNo === deviceNo)
  const seen = new Set(catalog.map((c) => c.code))
  for (const row of deviceRows) {
    if (deviceNoOf(row) !== deviceNo && pickField(row, ['登记编号']) !== deviceNo) continue
    const code = credentialCodeOfRow(row)
    if (!code || seen.has(code)) continue
    seen.add(code)
    catalog.push({
      code,
      deviceNo,
      calibrationDate: pickField(row, ['校准日期']).slice(0, 10),
      validUntil: pickField(row, ['校准有效期至', '有效期至', '校准有效期']).slice(0, 10),
      title: `${deviceNo} 台账校准凭据 ${code}`,
      tone: 'normal',
    })
  }
  return catalog
}

export function resolveCredential(
  code: string,
  deviceNo: string,
  deviceRows: EntryRow[] = [],
): CalibrationCredential {
  const key = code.trim()
  const catalog = credentialCatalogForDevice(deviceNo, deviceRows)
  return catalog.find((c) => c.code === key) ?? {
    code: key,
    deviceNo,
    calibrationDate: '',
    validUntil: '',
    title: `${deviceNo} 校准凭据 ${key}`,
    tone: 'normal' as const,
  }
}

// ------------------------------------------------------------
// 凭据登记（测量 → 凭据 的关联快照）
// ------------------------------------------------------------

export interface CredentialAssignment {
  regNo: string
  credentialCode: string
  credentialTitle: string
  calibrationDate: string
  validUntil: string
  registeredAt: string
  registeredBy?: string
}

// ------------------------------------------------------------
// 看板：按校准批次分组受影响测量
// ------------------------------------------------------------

export interface BoardCard {
  regNo: string
  row: EntryRow | null
  deviceNo: string
  measureDate: string
  segment: string
  wavelength: string
  attenuation: string
  assignment: CredentialAssignment | null
  credential: CalibrationCredential | null
  validity: CredentialValidity
  /** 测量当日使用过期凭据 → 需要复查待办 */
  needsReview: boolean
  /** 尚未登记凭据，台账员需先登记 */
  registrationRequired: boolean
  reason: string
  laneKey: string
}

export interface BoardLane {
  key: string
  title: string
  /** 移动端窄屏使用的简短列标题 */
  shortTitle: string
  subtitle: string
  tone: 'danger' | 'ok' | 'muted' | 'normal'
  cards: BoardCard[]
}

export interface DeviceBoard {
  deviceNo: string
  lanes: BoardLane[]
  cards: BoardCard[]
}

function cardFromOt(
  row: EntryRow | undefined,
  regNo: string,
  deviceNo: string,
  assignments: Record<string, CredentialAssignment>,
  catalog: CalibrationCredential[],
): BoardCard {
  const assignment = assignments[regNo] ?? null
  const credential = assignment
    ? catalog.find((c) => c.code === assignment.credentialCode) ?? {
        code: assignment.credentialCode,
        deviceNo,
        calibrationDate: assignment.calibrationDate,
        validUntil: assignment.validUntil,
        title: assignment.credentialTitle,
        tone: 'normal' as const,
      }
    : null
  const measureDate = row ? measureDateOf(row) : SCENARIO.measureDateA
  const validity = evaluateCredentialAtDate(credential, measureDate)
  const registrationRequired = !assignment
  const needsReview = validity === 'expired'

  let reason: string
  if (registrationRequired) {
    reason = '尚未登记该测量使用的校准凭据；发起复查前需由台账员按登记编号补登。'
  } else if (needsReview) {
    reason = `测量日 ${measureDate} 晚于凭据有效期至 ${credential?.validUntil || '—'}，当日使用过期凭据，该批测量需要复查。`
  } else if (validity === 'valid') {
    reason = `测量日 ${measureDate} 凭据在有效期内（${credential?.calibrationDate || '—'} 至 ${credential?.validUntil || '—'}），读数可作为合规验证，无需复查。`
  } else {
    reason = `${validityText(validity)}，请核对凭据签发与有效期后再判定。`
  }

  const laneKey = assignment ? `cred:${assignment.credentialCode}` : 'pending-registration'
  return {
    regNo,
    row: row ?? null,
    deviceNo,
    measureDate,
    segment: row ? pickField(row, SEGMENT_KEYS) : '',
    wavelength: row ? pickField(row, WAVELENGTH_KEYS) : '',
    attenuation: row ? pickField(row, ATTENUATION_KEYS) : '',
    assignment,
    credential,
    validity,
    needsReview,
    registrationRequired,
    reason,
    laneKey,
  }
}

/**
 * 构建某台仪器的校准影响看板。
 * 看板列 = 该仪器的每次校准凭据批次（按校准日期升序，过期批次在前），
 * 外加「待登记凭据」列；测量卡片按台账员登记的凭据归入对应校准批次。
 */
export function buildDeviceBoard(
  deviceNo: string,
  otRows: EntryRow[],
  deviceRows: EntryRow[],
  assignments: Record<string, CredentialAssignment>,
): DeviceBoard {
  const key = deviceNo.trim() || SCENARIO.deviceNo
  const catalog = credentialCatalogForDevice(key, deviceRows)

  // 收集属于该仪器的测量：显式仪器编号匹配，或场景固定两笔登记编号兜底。
  const regNos: string[] = []
  for (const row of otRows) {
    const reg = regNoOf(row)
    if (!reg) continue
    const linked = deviceNoOf(row) === key || pickField(row, ['仪器编号']) === key
    if (linked && !regNos.includes(reg)) regNos.push(reg)
  }
  if (key === SCENARIO.deviceNo) {
    for (const fallback of [SCENARIO.otA, SCENARIO.otB]) {
      if (!regNos.includes(fallback)) regNos.push(fallback)
    }
  }

  const cards = regNos.map((reg) =>
    cardFromOt(findOtRowByReg(otRows, reg), reg, key, assignments, catalog),
  )

  const lanes: BoardLane[] = catalog.map((cred) => ({
    key: `cred:${cred.code}`,
    title: cred.title,
    shortTitle:
      cred.tone === 'expired'
        ? `过期校准批次 · 旧凭据 ${cred.code}`
        : cred.tone === 'supplemental'
          ? `12月8日补校批次 · 新凭据 ${cred.code}`
          : `校准批次 · ${cred.code}`,
    subtitle:
      cred.tone === 'expired'
        ? '过期校准批次：测量当日使用该凭据的测量列入复查范围'
        : cred.tone === 'supplemental'
          ? '补校后合规批次：凭据有效期内的测量无需复查，读数可验证'
          : '校准批次',
    tone: cred.tone === 'expired' ? 'danger' : cred.tone === 'supplemental' ? 'ok' : 'normal',
    cards: cards.filter((card) => card.laneKey === `cred:${cred.code}`),
  }))

  // 登记了目录外凭据的测量，单独成列，保证「受哪次校准影响」可追溯。
  for (const card of cards) {
    if (card.assignment && !catalog.some((c) => c.code === card.assignment?.credentialCode)) {
      const laneKey = card.laneKey
      let lane = lanes.find((item) => item.key === laneKey)
      if (!lane) {
        lane = {
          key: laneKey,
          title: `校准凭据 ${card.assignment.credentialCode}`,
          shortTitle: `校准批次 · ${card.assignment.credentialCode}`,
          subtitle: '台账外登记的校准凭据批次',
          tone: 'normal',
          cards: [],
        }
        lanes.push(lane)
      }
      lane.cards.push(card)
    }
  }

  const pendingCards = cards.filter((card) => card.registrationRequired)
  if (pendingCards.length || lanes.some((lane) => lane.key === 'pending-registration')) {
    lanes.push({
      key: 'pending-registration',
      title: '待登记校准凭据',
      shortTitle: '待登记凭据批次',
      subtitle: '台账员按登记编号补登各测量当日使用的凭据后，卡片归入对应校准批次',
      tone: 'muted',
      cards: pendingCards,
    })
  }

  // 排序：有卡片的列优先（初始时「待登记」工作列在最前；登记后过期/补校批次列自然就位），
  // 同档内按 危险（过期）→ 合规补校 → 普通 → 待登记 的业务顺序。
  const order: Record<BoardLane['tone'], number> = { danger: 0, ok: 1, normal: 2, muted: 3 }
  lanes.sort(
    (a, b) =>
      Number(b.cards.length > 0) - Number(a.cards.length > 0) ||
      order[a.tone] - order[b.tone] ||
      a.key.localeCompare(b.key),
  )

  return { deviceNo: key, lanes, cards }
}

/** 光时域测试工作台的复查待办候选：仅过期凭据批次。 */
export function reviewCandidates(
  board: DeviceBoard,
): BoardCard[] {
  return board.cards.filter((card) => card.needsReview)
}

// ------------------------------------------------------------
// 复查用例状态机（纯 reducer，持久化由 calibration-store 负责）
// ------------------------------------------------------------

export type ReviewStatus = '待接手' | '已接手' | '复测中' | '已确认'

export interface TakeoverRecord {
  tester: string
  at: string
  /** 该用例累计的有效接手序号（始终为 1，重开不递增） */
  seq: number
}

export interface TakeoverAttempt {
  tester: string
  at: string
  accepted: boolean
  reason?: string
}

export interface ReviewEvent {
  at: string
  type:
    | 'credential-registered'
    | 'review-created'
    | 'takeover-claim'
    | 'takeover-conflict'
    | 'retest-confirmed'
    | 'calibration-corrected'
  actor?: string
  message: string
}

export interface RetestResult {
  tester: string
  at: string
  retestDate: string
  attenuation: string
  conclusion: string
  note: string
}

export interface ReviewSnapshot {
  credentialCode: string
  credentialTitle: string
  calibrationDate: string
  validUntil: string
  validityAtDate: CredentialValidity
  measureDate: string
}

export interface ReviewCase {
  regNo: string
  deviceNo: string
  segment: string
  attenuation: string
  status: ReviewStatus
  /** 发起复查时固化的测量凭据快照；仪器当前校准更正不影响它。 */
  snapshot: ReviewSnapshot
  createdAt: string
  createdBy?: string
  takeover: TakeoverRecord | null
  /** 并发接手审计：含失败的争抢尝试，有效接手只有一条。 */
  takeoverAttempts: TakeoverAttempt[]
  events: ReviewEvent[]
  retest: RetestResult | null
  confirmedAt: string | null
}

export function createReviewCase(card: BoardCard, at: string, createdBy?: string): ReviewCase {
  if (!card.assignment || !card.credential) {
    throw new Error(` ${card.regNo} 尚未登记校准凭据，不能发起复查`)
  }
  const snapshot: ReviewSnapshot = {
    credentialCode: card.assignment.credentialCode,
    credentialTitle: card.assignment.credentialTitle,
    calibrationDate: card.assignment.calibrationDate || card.credential.calibrationDate,
    validUntil: card.assignment.validUntil || card.credential.validUntil,
    validityAtDate: card.validity,
    measureDate: card.measureDate,
  }
  const review: ReviewCase = {
    regNo: card.regNo,
    deviceNo: card.deviceNo,
    segment: card.segment,
    attenuation: card.attenuation,
    status: '待接手',
    snapshot,
    createdAt: at,
    createdBy,
    takeover: null,
    takeoverAttempts: [],
    events: [
      {
        at,
        type: 'review-created',
        actor: createdBy,
        message: `台账员按登记编号 ${card.regNo} 发起校准复查；固化测量当日凭据 ${snapshot.credentialCode}（${validityText(snapshot.validityAtDate)}）。`,
      },
    ],
    retest: null,
    confirmedAt: null,
  }
  return review
}

export interface ClaimResult {
  case: ReviewCase
  accepted: boolean
  /** idempotent：同一测试员重复点击/重开后的再次接手请求 */
  idempotent?: boolean
  conflictOwner?: string
  message: string
}

/**
 * 接手 CAS 归并：
 * - 尚无接手 → 接受，写入唯一有效 takeover；
 * - 同一测试员再次请求 → 幂等返回原接手，不产生第二笔；
 * - 不同测试员并发/重复接手 → 拒绝并记录失败尝试，原接手保持唯一。
 */
export function claimTakeoverCase(current: ReviewCase, tester: string, at: string): ClaimResult {
  const name = tester.trim()
  if (!name) {
    return { case: current, accepted: false, message: '请输入接手测试员姓名' }
  }
  const attempts = [...current.takeoverAttempts]
  if (current.takeover) {
    if (current.takeover.tester === name) {
      return {
        case: current,
        accepted: true,
        idempotent: true,
        message: `该复查已由 ${name} 接手，重开页面继续原复查，不重复建立接手。`,
      }
    }
    attempts.push({ tester: name, at, accepted: false, reason: `已由 ${current.takeover.tester} 有效接手` })
    const next: ReviewCase = {
      ...current,
      takeoverAttempts: attempts,
      events: [
        ...current.events,
        {
          at,
          type: 'takeover-conflict',
          actor: name,
          message: `测试员 ${name} 并发接手被拒绝：该复查唯一有效接手为 ${current.takeover.tester}（${current.takeover.at}）。`,
        },
      ],
    }
    return {
      case: next,
      accepted: false,
      conflictOwner: current.takeover.tester,
      message: `并发接手未生效：${current.regNo} 已由 ${current.takeover.tester} 接手，只保留一条有效接手。`,
    }
  }

  const takeover: TakeoverRecord = { tester: name, at, seq: 1 }
  attempts.push({ tester: name, at, accepted: true })
  const next: ReviewCase = {
    ...current,
    status: '已接手',
    takeover,
    takeoverAttempts: attempts,
    events: [
      ...current.events,
      {
        at,
        type: 'takeover-claim',
        actor: name,
        message: `测试员 ${name} 凭原登记编号 ${current.regNo} 接手复查（工作台已受理）。`,
      },
    ],
  }
  return { case: next, accepted: true, message: `接手成功：${name} 已受理 ${current.regNo} 复查。` }
}

export interface RetestInput {
  tester: string
  retestDate: string
  attenuation: string
  conclusion: string
  note: string
}

/** 测试员继续复查并提交复测确认 → 形成可按原登记号查到的已确认历史复测。 */
export function confirmRetestCase(current: ReviewCase, input: RetestInput, at: string): ReviewCase {
  const tester = input.tester.trim() || current.takeover?.tester || '测试员'
  const retest: RetestResult = { ...input, tester, at }
  return {
    ...current,
    status: '已确认',
    retest,
    confirmedAt: at,
    events: [
      ...current.events,
      {
        at,
        type: 'retest-confirmed',
        actor: tester,
        message: `复测完成并确认：复测日期 ${input.retestDate || '—'}，衰减 ${input.attenuation || '—'}，结论「${input.conclusion}」。该笔历史复测按登记编号 ${current.regNo} 留存。`,
      },
    ],
  }
}

/** 补校员更正仪器当前校准记录时，给相关复查追加审计事件（快照不变）。 */
export function appendCorrectionEvent(
  current: ReviewCase,
  patch: { credentialCode: string; calibrationDate: string },
  at: string,
  actor?: string,
): ReviewCase {
  return {
    ...current,
    events: [
      ...current.events,
      {
        at,
        type: 'calibration-corrected',
        actor,
        message: `仪器 ${current.deviceNo} 当前校准记录已更正为 ${patch.credentialCode}（${patch.calibrationDate} 补校）；本笔复查仍以测量时快照凭据 ${current.snapshot.credentialCode} 为准。`,
      },
    ],
  }
}

// ------------------------------------------------------------
// 台账校准更正审计
// ------------------------------------------------------------

export interface CalibrationCorrection {
  deviceNo: string
  at: string
  actor: string
  before: Record<string, string>
  after: Record<string, string>
  note: string
}

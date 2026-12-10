// @ts-nocheck
/**
 * 仪器校准影响复查领域 —— 关键业务规则单测
 * 覆盖：凭据在测量当日的有效性判定、看板批次分组、复查快照、
 * 并发接手 CAS 归并、复测确认与补校更正事件。
 */

import { describe, expect, it } from 'vitest'
import {
  SCENARIO,
  buildDeviceBoard,
  claimTakeoverCase,
  confirmRetestCase,
  createReviewCase,
  evaluateCredentialAtDate,
  EQ18_CREDENTIALS,
  findOtRowByReg,
  validityText,
} from '@/domain/calibration'

function otRow(overrides = {}) {
  return {
    id: 4,
    status: '已确认',
    pending: false,
    abnormal: false,
    区段编号: 'SEGM-18',
    测试波长: '1550nm',
    衰减值: '0.27',
    测试日期: '2026-12-06',
    仪器编号: 'EQ-18',
    校准凭据: '',
    登记编号: 'OT-18A',
    ...overrides,
  }
}

const deviceRows = [
  {
    id: 18,
    status: '已确认',
    仪器编号: 'EQ-18',
    仪器型号: 'OTDR-1800',
    校准日期: '2025-11-20',
    校准凭据: SCENARIO.oldCredentialCode,
    校准有效期至: '2026-11-20',
    登记编号: 'EQ-18',
  },
]

describe('凭据在测量当日的有效性', () => {
  const oldCred = EQ18_CREDENTIALS[0]
  const newCred = EQ18_CREDENTIALS[1]

  it('OT-18A（12-06）使用旧凭据（有效期至 11-20）→ expired', () => {
    expect(oldCred.code).toBe('CAL-EQ18-20251120')
    expect(evaluateCredentialAtDate(oldCred, '2026-12-06')).toBe('expired')
    expect(validityText(evaluateCredentialAtDate(oldCred, '2026-12-06'))).toContain('已过期')
  })

  it('OT-18B（12-09）使用 12-08 补校新凭据 → valid', () => {
    expect(newCred.code).toBe('CAL-EQ18-20261208')
    expect(evaluateCredentialAtDate(newCred, '2026-12-09')).toBe('valid')
  })

  it('旧凭据在有效期内（2026-11-19）→ valid；到期日当天仍有效（按日期比较）', () => {
    expect(evaluateCredentialAtDate(oldCred, '2026-11-19')).toBe('valid')
    expect(evaluateCredentialAtDate(oldCred, '2026-11-20')).toBe('valid')
  })

  it('测量日早于凭据签发日 → not-issued；日期缺失 → unknown', () => {
    expect(evaluateCredentialAtDate(newCred, '2026-12-07')).toBe('not-issued')
    expect(evaluateCredentialAtDate(newCred, '')).toBe('unknown')
    expect(evaluateCredentialAtDate(undefined, '2026-12-06')).toBe('unknown')
  })
})

describe('校准影响看板分组', () => {
  const otRows = [
    otRow(),
    otRow({
      id: 5,
      衰减值: '0.24',
      测试日期: '2026-12-09',
      登记编号: 'OT-18B',
      校准凭据: '',
    }),
  ]

  it('未登记凭据时两笔都在待登记列且要求先登记', () => {
    const board = buildDeviceBoard('EQ-18', otRows, deviceRows, {})
    const a = board.cards.find((c) => c.regNo === 'OT-18A')
    const b = board.cards.find((c) => c.regNo === 'OT-18B')
    expect(a.registrationRequired).toBe(true)
    expect(a.needsReview).toBe(false)
    expect(b.registrationRequired).toBe(true)
    const pending = board.lanes.find((lane) => lane.key === 'pending-registration')
    expect(pending.cards.map((c) => c.regNo)).toEqual(['OT-18A', 'OT-18B'])
  })

  it('登记后 OT-18A 入旧过期列并标记需复查，OT-18B 入补校列且合规', () => {
    const assignments = {
      'OT-18A': {
        regNo: 'OT-18A',
        credentialCode: SCENARIO.oldCredentialCode,
        credentialTitle: '旧凭据',
        calibrationDate: '2025-11-20',
        validUntil: '2026-11-20',
        registeredAt: '2026-12-10 10:00:00',
      },
      'OT-18B': {
        regNo: 'OT-18B',
        credentialCode: SCENARIO.newCredentialCode,
        credentialTitle: '补校新凭据',
        calibrationDate: '2026-12-08',
        validUntil: '2027-12-08',
        registeredAt: '2026-12-10 10:01:00',
      },
    }
    const board = buildDeviceBoard('EQ-18', otRows, deviceRows, assignments)
    const laneOld = board.lanes.find((lane) => lane.key === `cred:${SCENARIO.oldCredentialCode}`)
    const laneNew = board.lanes.find((lane) => lane.key === `cred:${SCENARIO.newCredentialCode}`)
    expect(laneOld.cards.map((c) => c.regNo)).toEqual(['OT-18A'])
    expect(laneNew.cards.map((c) => c.regNo)).toEqual(['OT-18B'])
    const a = board.cards.find((c) => c.regNo === 'OT-18A')
    const b = board.cards.find((c) => c.regNo === 'OT-18B')
    expect(a.needsReview).toBe(true)
    expect(a.validity).toBe('expired')
    expect(b.needsReview).toBe(false)
    expect(b.validity).toBe('valid')
    // 有卡片的列排在空列之前
    expect(board.lanes[0].key).toBe(`cred:${SCENARIO.oldCredentialCode}`)
  })

  it('按登记编号查找兼容字段', () => {
    expect(findOtRowByReg(otRows, 'OT-18B')?.['测试日期']).toBe('2026-12-09')
    expect(findOtRowByReg(otRows, 'OT-18X')).toBeUndefined()
  })
})

describe('复查用例状态机与并发接手', () => {
  function expiredCard() {
    const board = buildDeviceBoard(
      'EQ-18',
      [otRow()],
      deviceRows,
      {
        'OT-18A': {
          regNo: 'OT-18A',
          credentialCode: SCENARIO.oldCredentialCode,
          credentialTitle: '旧凭据',
          calibrationDate: '2025-11-20',
          validUntil: '2026-11-20',
          registeredAt: '2026-12-10 10:00:00',
        },
      },
    )
    return board.cards.find((c) => c.regNo === 'OT-18A')!
  }

  it('发起复查时固化旧凭据快照', () => {
    const review = createReviewCase(expiredCard(), '2026-12-10 11:00:00', '台账员')
    expect(review.status).toBe('待接手')
    expect(review.snapshot.credentialCode).toBe(SCENARIO.oldCredentialCode)
    expect(review.snapshot.validityAtDate).toBe('expired')
    expect(review.takeover).toBeNull()
  })

  it('两个测试员并发接手：第一个有效，第二个被拒且唯一接手不变', () => {
    let review = createReviewCase(expiredCard(), '2026-12-10 11:00:00')
    const first = claimTakeoverCase(review, '测试员甲', '2026-12-10 11:01:00')
    expect(first.accepted).toBe(true)
    expect(first.case.takeover?.tester).toBe('测试员甲')
    expect(first.case.takeover?.seq).toBe(1)
    review = first.case

    const second = claimTakeoverCase(review, '测试员乙', '2026-12-10 11:01:01')
    expect(second.accepted).toBe(false)
    expect(second.conflictOwner).toBe('测试员甲')
    expect(second.case.takeover?.tester).toBe('测试员甲')
    expect(second.case.takeoverAttempts).toHaveLength(2)
    expect(second.case.takeoverAttempts.filter((a) => a.accepted)).toHaveLength(1)
  })

  it('同一测试员重开后再次请求为幂等，不产生第二笔接手', () => {
    let review = createReviewCase(expiredCard(), 't0')
    review = claimTakeoverCase(review, '测试员甲', 't1').case
    const again = claimTakeoverCase(review, '测试员甲', 't2')
    expect(again.accepted).toBe(true)
    expect(again.idempotent).toBe(true)
    expect(again.case.takeoverAttempts).toHaveLength(1)
    expect(again.case.takeover?.at).toBe('t1')
  })

  it('空姓名不能接手', () => {
    const review = createReviewCase(expiredCard(), 't0')
    const result = claimTakeoverCase(review, '   ', 't1')
    expect(result.accepted).toBe(false)
  })

  it('复测确认后形成已确认历史复测并记录复测员', () => {
    let review = createReviewCase(expiredCard(), 't0')
    review = claimTakeoverCase(review, '测试员丙', 't1').case
    const confirmed = confirmRetestCase(
      review,
      {
        tester: '测试员丁',
        retestDate: '2026-12-10',
        attenuation: '0.26',
        conclusion: '读数复核合规',
        note: '下一位测试员继续',
      },
      't2',
    )
    expect(confirmed.status).toBe('已确认')
    expect(confirmed.confirmedAt).toBe('t2')
    expect(confirmed.retest?.tester).toBe('测试员丁')
    expect(confirmed.takeover?.tester).toBe('测试员丙')
    expect(confirmed.events.some((e) => e.type === 'retest-confirmed')).toBe(true)
  })
})

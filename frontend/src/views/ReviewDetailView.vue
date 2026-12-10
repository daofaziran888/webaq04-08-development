<template>
  <section class="review-page page" data-testid="review-page" :data-reg="regNo">
    <header class="review-head">
      <nav class="cal-crumb" aria-label="面包屑">
        <RouterLink to="/ot">光时域测试工作台</RouterLink>
        <span>/</span>
        <RouterLink :to="`/calibration/${deviceNo}`">仪器校准区 · {{ deviceNo }}</RouterLink>
        <span>/</span>
        <strong>{{ regNo }}</strong>
      </nav>
      <div class="review-title-row">
        <h2 class="cal-title">光时域测试复查 · {{ regNo }}</h2>
        <span v-if="review" class="badge" :class="statusBadgeClass(review.status)" data-testid="review-status">
          复查状态：{{ review.status }}
        </span>
        <span v-else-if="decision?.needsReview" class="badge badge-warn" data-testid="review-status">待发起复查</span>
        <span v-else-if="decision?.validity === 'valid'" class="badge badge-ok" data-testid="review-status">合规 · 无需复查</span>
        <span v-else class="badge badge-muted" data-testid="review-status">凭据待登记</span>
      </div>
      <div class="review-lookup">
        <input
          v-model="lookupReg"
          data-testid="review-lookup-input"
          placeholder="凭原登记编号重新打开，如 OT-18A"
          @keyup.enter="lookup"
        />
        <button class="btn primary" type="button" data-testid="review-lookup-btn" @click="lookup">按登记编号打开</button>
      </div>
    </header>

    <p v-if="message" class="cal-notice" :class="message.ok ? 'ok' : 'err'" role="status" data-testid="review-message">
      {{ message.text }}
    </p>

    <!-- 原始测量读数核对（现场人员凭原测量号核对） -->
    <article class="review-card" data-testid="original-measurement">
      <header><h3>原测量记录与读数</h3><span class="muted-text">按原登记编号 {{ regNo }} 核对，读数不随后续校准更正改变</span></header>
      <dl class="review-dl">
        <div><dt>登记编号</dt><dd data-testid="original-reg-no">{{ regNo }}</dd></div>
        <div><dt>测试日期</dt><dd data-testid="original-date">{{ card?.measureDate || otDate || '—' }}</dd></div>
        <div><dt>仪器编号</dt><dd data-testid="original-device">{{ deviceNo }}</dd></div>
        <div><dt>区段编号</dt><dd data-testid="original-segment">{{ card?.segment || otSegment || '—' }}</dd></div>
        <div><dt>测试波长</dt><dd data-testid="original-wavelength">{{ card?.wavelength || otWavelength || '—' }}</dd></div>
        <div><dt>衰减值 / 读数</dt><dd data-testid="original-attenuation">{{ card?.attenuation || otAttenuation || '—' }} dB/km</dd></div>
        <div><dt>原记录状态</dt><dd>{{ otRow?.status ?? '台账中未找到该行' }}</dd></div>
      </dl>
      <div class="review-card-actions">
        <RouterLink class="btn" :to="`/ot?reg=${encodeURIComponent(regNo)}`" data-testid="view-original-row">
          在光时域测试清单中按原登记号查验
        </RouterLink>
      </div>
    </article>

    <!-- 凭据快照：本笔测量当日实际使用的校准凭据，不被当前校准更正覆盖 -->
    <article class="review-card snapshot-card" :class="snapshotExpired ? 'card-danger' : 'card-ok'" data-testid="credential-snapshot">
      <header>
        <h3>该测量所用校准凭据（快照）</h3>
        <span class="badge" :class="snapshotExpired ? 'badge-danger' : snapshotValid ? 'badge-ok' : 'badge-muted'" data-testid="snapshot-verdict">
          {{ snapshotVerdictText }}
        </span>
      </header>

      <template v-if="review">
        <dl class="review-dl">
          <div><dt>快照凭据编号</dt><dd class="cred-code" data-testid="snapshot-credential-code">{{ review.snapshot.credentialCode }}</dd></div>
          <div><dt>凭据说明</dt><dd>{{ review.snapshot.credentialTitle }}</dd></div>
          <div><dt>校准 / 有效期至</dt><dd>{{ review.snapshot.calibrationDate || '—' }} 至 {{ review.snapshot.validUntil || '—' }}</dd></div>
          <div><dt>测量当日判定</dt><dd data-testid="snapshot-validity">{{ validityText(review.snapshot.validityAtDate) }}</dd></div>
        </dl>
      </template>

      <template v-else-if="assignment">
        <dl class="review-dl">
          <div><dt>已登记凭据编号</dt><dd class="cred-code" data-testid="snapshot-credential-code">{{ assignment.credentialCode }}</dd></div>
          <div><dt>校准 / 有效期至</dt><dd>{{ assignment.calibrationDate || '—' }} 至 {{ assignment.validUntil || '—' }}</dd></div>
          <div><dt>测量当日判定</dt><dd data-testid="snapshot-validity">{{ card ? validityText(card.validity) : '—' }}</dd></div>
        </dl>
      </template>

      <template v-else>
        <p class="muted-text" data-testid="snapshot-empty">
          台账员尚未登记 {{ regNo }} 测量当日使用的校准凭据。请先登记（可选择 EQ-18 旧凭据或 12 月 8 日补校新凭据）。
        </p>
        <div class="inline-cred">
          <input
            v-model="inlineCredential"
            data-testid="review-cred-input"
            list="review-cred-options"
            placeholder="校准凭据编号"
          />
          <datalist id="review-cred-options">
            <option :value="SCENARIO.oldCredentialCode">EQ-18 旧凭据（2025-11-20 至 2026-11-20，已过期）</option>
            <option :value="SCENARIO.newCredentialCode">EQ-18 12月8日补校凭据（2026-12-08 至 2027-12-08）</option>
          </datalist>
          <button class="btn primary" type="button" data-testid="review-cred-save" @click="saveInlineCredential">登记凭据</button>
          <button class="btn tiny" type="button" data-testid="review-cred-old" @click="inlineCredential = SCENARIO.oldCredentialCode">旧凭据</button>
          <button class="btn tiny" type="button" data-testid="review-cred-new" @click="inlineCredential = SCENARIO.newCredentialCode">12月8日补校新凭据</button>
        </div>
      </template>

      <div class="current-device-cred" data-testid="current-device-credential">
        <strong>仪器台账当前校准凭据：</strong>
        <code class="cred-code">{{ currentDevice?.['校准凭据'] || '—' }}</code>
        （校准日期 {{ currentDevice?.['校准日期'] || '—' }}，有效期至 {{ currentDevice?.['校准有效期至'] || '—' }}）
        <p v-if="credentialChanged" class="snapshot-lock-note" data-testid="snapshot-lock-note">
          台账当前凭据已在补校后更正为新凭据；本笔复查仍确认 {{ regNo }} 原测量使用的是
          <strong>{{ review?.snapshot.credentialCode ?? assignment?.credentialCode }}</strong>（旧凭据快照），更正不会改写它。
        </p>
      </div>
    </article>

    <!-- 合规测量：OT-18B 无需复查，读数仍可查验 -->
    <article v-if="!review && decision?.validity === 'valid'" class="review-card verify-card" data-testid="no-review-panel">
      <header><h3>合规验证结论</h3><span class="badge badge-ok">OT-18B 无需复查</span></header>
      <p>
        {{ regNo }} 于 {{ card?.measureDate }} 使用 {{ assignment?.credentialCode ?? SCENARIO.newCredentialCode }}
        （2026-12-08 补校新凭据，有效期至 2027-12-08），测量当日凭据有效；衰减读数
        <strong>{{ card?.attenuation || otAttenuation || '—' }}</strong> 为合规读数，可继续作为验证依据。
      </p>
      <div class="review-card-actions">
        <RouterLink class="btn primary" :to="`/ot?reg=${encodeURIComponent(regNo)}`" data-testid="verify-reading-link">
          凭原测量号查验 OT-18B 合规读数
        </RouterLink>
        <RouterLink class="btn" to="/calibration/EQ-18">返回校准看板</RouterLink>
      </div>
    </article>

    <!-- 待发起：过期批次在本页也可直接发起复查 -->
    <article v-if="!review && decision?.needsReview" class="review-card workflow-card" data-testid="initiate-panel">
      <header><h3>发起复查</h3><span class="badge badge-warn">过期凭据批次</span></header>
      <p>该笔测量登记的凭据在测量当日已过期，发起后将在光时域测试工作台生成 {{ regNo }} 复查待办。</p>
      <button class="btn primary" type="button" data-testid="create-review-btn" :disabled="busy" @click="create">
        发起 {{ regNo }} 复查
      </button>
    </article>

    <!-- 复查协作：接手 / 冲突 / 继续复测 / 历史 -->
    <template v-if="review">
      <article class="review-card workflow-card" data-testid="takeover-panel">
        <header>
          <h3>测试员接手</h3>
          <span class="badge" :class="statusBadgeClass(review.status)">{{ review.status }}</span>
        </header>

        <div v-if="!review.takeover" class="takeover-form">
          <label class="takeover-name">
            <span>接手测试员姓名（凭原登记号接手）</span>
            <input v-model="testerName" data-testid="tester-name" placeholder="如 测试员甲 / 测试员乙" />
          </label>
          <div class="takeover-actions">
            <button class="btn primary" type="button" data-testid="takeover-btn" :disabled="busy" @click="takeOver">
              {{ busy ? '受理中…' : `实际接手 ${regNo}` }}
            </button>
            <span class="muted-text">两个测试员并发接手时，只有第一条有效；重开页面不会自动新建接手。</span>
          </div>
        </div>

        <div v-else class="takeover-done" data-testid="original-takeover">
          <p class="takeover-owner-line">
            <span class="badge badge-ok">唯一有效接手</span>
            原接手人：<strong data-testid="original-tester">{{ review.takeover.tester }}</strong>
            ｜ 受理时间：<span data-testid="original-takeover-at">{{ review.takeover.at }}</span>
            ｜ 接手序号：{{ review.takeover.seq }}
          </p>
          <p v-if="conflictText" class="conflict-line" data-testid="takeover-conflict">{{ conflictText }}</p>
          <p class="muted-text">下一位测试员可凭 {{ regNo }} 重新打开本页核对原接手与原凭据，并在下方继续本次复查，无需也不会形成第二笔接手。</p>
        </div>

        <div v-if="review.takeoverAttempts.length > 1 || hasConflictAttempt" class="attempt-list" data-testid="takeover-attempts">
          <h4>并发接手审计（共 {{ review.takeoverAttempts.length }} 次请求，仅 1 条有效）</h4>
          <ul>
            <li v-for="(attempt, index) in review.takeoverAttempts" :key="index" :data-testid="`takeover-attempt-${index}`">
              {{ attempt.at }} ｜ {{ attempt.tester }} ｜
              <span :class="attempt.accepted ? 'ok-text' : 'err-text'">{{ attempt.accepted ? '接手有效' : `未生效：${attempt.reason ?? '已被占用'}` }}</span>
            </li>
          </ul>
        </div>
      </article>

      <article class="review-card retest-card" data-testid="retest-panel">
        <header><h3>继续复查 · 复测登记与确认</h3></header>
        <template v-if="!review.retest">
          <p class="muted-text">原接手 {{ review.takeover?.tester ?? '—' }} 已受理；复测完成后提交确认，形成可按原登记号查到的历史复测。下一位测试员可在此登记继续复查人，不会新建接手。</p>
          <div class="retest-form">
            <label><span>继续复查测试员（留空则沿用原接手人 {{ review.takeover?.tester ?? '—' }}）</span><input v-model="continueTester" data-testid="continue-tester" placeholder="下一位测试员姓名" /></label>
            <label><span>复测日期</span><input v-model="retestForm.retestDate" type="date" data-testid="retest-date" /></label>
            <label><span>复测衰减值 (dB/km)</span><input v-model="retestForm.attenuation" data-testid="retest-attenuation" placeholder="如 0.26" /></label>
            <label><span>复测结论</span>
              <select v-model="retestForm.conclusion" data-testid="retest-conclusion">
                <option>读数复核合规，原凭据问题已通过补校流程闭环</option>
                <option>复测读数仍异常，转故障定位</option>
                <option>需再次复测</option>
              </select>
            </label>
            <label class="retest-note-field"><span>复测备注</span><input v-model="retestForm.note" data-testid="retest-note" placeholder="复测过程与核对说明" /></label>
          </div>
          <button class="btn primary" type="button" data-testid="confirm-retest-btn" :disabled="busy || !review.takeover" @click="confirmRetest">
            提交复测确认（完成本次复查）
          </button>
        </template>
        <div v-else class="retest-result" data-testid="retest-result">
          <p><span class="badge badge-ok">已确认的历史复测</span> 确认时间 {{ review.confirmedAt }}</p>
          <dl class="review-dl">
            <div><dt>复测测试员</dt><dd data-testid="retest-tester">{{ review.retest.tester }}</dd></div>
            <div><dt>复测日期</dt><dd>{{ review.retest.retestDate || '—' }}</dd></div>
            <div><dt>复测衰减</dt><dd>{{ review.retest.attenuation || '—' }}</dd></div>
            <div><dt>结论</dt><dd data-testid="retest-conclusion-text">{{ review.retest.conclusion }}</dd></div>
            <div v-if="review.retest.note"><dt>备注</dt><dd>{{ review.retest.note }}</dd></div>
          </dl>
          <p class="muted-text">该历史复测始终按原登记编号 {{ regNo }} 可查（本页与光时域测试工作台历史列表均可打开）。</p>
        </div>
      </article>

      <article class="review-card timeline-card" data-testid="review-history">
        <header><h3>复查流转记录（按原登记号留存）</h3></header>
        <ol class="timeline">
          <li v-for="(event, index) in review.events" :key="index" :data-testid="`review-event-${index}`">
            <time>{{ event.at }}</time>
            <p>{{ event.message }}</p>
          </li>
        </ol>
      </article>
    </template>

    <footer class="review-foot">
      <RouterLink class="btn" to="/calibration/EQ-18">返回 EQ-18 校准看板</RouterLink>
      <RouterLink class="btn" to="/ot">返回光时域测试工作台</RouterLink>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  findDeviceByNo,
  findOtRowByReg,
  validityText,
  todayDay,
  SCENARIO,
  type BoardCard,
  type ReviewCase,
} from '@/domain/calibration'
import { buildDeviceBoard } from '@/domain/calibration'
import {
  claimReview,
  createReview,
  getCredentialAssignment,
  getReview,
  registerCredential,
  submitRetest,
  subscribeCalibration,
} from '@/data/calibration-store'
import type { CredentialAssignment } from '@/domain/calibration'

const route = useRoute()
const router = useRouter()

const regNo = computed(() => String(route.params.regNo ?? ''))
const lookupReg = ref(regNo.value)
const testerName = ref('')
const continueTester = ref('')
const inlineCredential = ref('')
const busy = ref(false)
const message = ref<{ ok: boolean; text: string } | null>(null)
const conflictText = ref('')

const otRow = ref<EntryRow | null>(null)
const currentDevice = ref<EntryRow | null>(null)
const assignment = ref<CredentialAssignment | null>(null)
const review = ref<ReviewCase | null>(null)
const card = ref<BoardCard | null>(null)

const retestForm = ref({
  retestDate: todayDay(),
  attenuation: '',
  conclusion: '读数复核合规，原凭据问题已通过补校流程闭环',
  note: '',
})

let unsubscribe: (() => void) | null = null

const deviceNo = computed(() => String(otRow.value?.['仪器编号'] ?? (regNo.value === SCENARIO.otB ? SCENARIO.deviceNo : SCENARIO.deviceNo)))
const otDate = computed(() => String(otRow.value?.['测试日期'] ?? otRow.value?.['测量日期'] ?? ''))
const otSegment = computed(() => String(otRow.value?.['区段编号'] ?? ''))
const otWavelength = computed(() => String(otRow.value?.['测试波长'] ?? ''))
const otAttenuation = computed(() => String(otRow.value?.['衰减值'] ?? ''))

const snapshotCode = computed(() => review.value?.snapshot.credentialCode ?? assignment.value?.credentialCode ?? '')
const snapshotExpired = computed(
  () => review.value?.snapshot.validityAtDate === 'expired' || card.value?.validity === 'expired',
)
const snapshotValid = computed(
  () => review.value?.snapshot.validityAtDate === 'valid' || card.value?.validity === 'valid',
)
const snapshotVerdictText = computed(() => {
  if (review.value) return validityText(review.value.snapshot.validityAtDate)
  if (card.value) return validityText(card.value.validity)
  if (assignment.value) return '凭据已登记，有效期待核对'
  return '凭据尚未登记'
})
const credentialChanged = computed(() => {
  const currentCode = String(currentDevice.value?.['校准凭据'] ?? '')
  return !!snapshotCode.value && !!currentCode && currentCode !== snapshotCode.value
})
const decision = computed<BoardCard | null>(() => card.value)
const hasConflictAttempt = computed(() => (review.value?.takeoverAttempts ?? []).some((item) => !item.accepted))

function statusBadgeClass(status: string): string {
  if (status === '已确认') return 'badge-ok'
  if (status === '已接手' || status === '复测中') return 'badge-info'
  return 'badge-warn'
}

function refresh(): void {
  const key = regNo.value
  const otRows = listRows('ot')
  const deviceRows = listRows('device')
  otRow.value = findOtRowByReg(otRows, key) ?? null
  const linkedDevice = String(otRow.value?.['仪器编号'] ?? SCENARIO.deviceNo)
  currentDevice.value = findDeviceByNo(deviceRows, linkedDevice) ?? findDeviceByNo(deviceRows, SCENARIO.deviceNo) ?? null
  assignment.value = getCredentialAssignment(key)
  review.value = getReview(key)

  const board = buildDeviceBoard(linkedDevice, otRows, deviceRows, { [key]: assignment.value ?? undefined } as Record<string, CredentialAssignment>)
  card.value = board.cards.find((item) => item.regNo === key) ?? null

  if (!retestForm.value.attenuation && otAttenuation.value) {
    retestForm.value.attenuation = otAttenuation.value
  }
}

function lookup(): void {
  const target = lookupReg.value.trim()
  if (!target) return
  void router.push(`/ot-review/${encodeURIComponent(target)}`)
}

function saveInlineCredential(): void {
  const result = registerCredential({ regNo: regNo.value, credentialCode: inlineCredential.value, registeredBy: '台账员' })
  message.value = { ok: result.ok, text: result.message }
  if (result.ok) inlineCredential.value = ''
  refresh()
}

function create(): void {
  const result = createReview(regNo.value, '台账员')
  message.value = { ok: result.ok, text: result.message }
  refresh()
}

async function takeOver(): Promise<void> {
  if (busy.value) return
  busy.value = true
  conflictText.value = ''
  try {
    const result = await claimReview(regNo.value, testerName.value)
    if (!result.accepted) {
      conflictText.value = result.message
      message.value = { ok: false, text: result.message }
    } else {
      message.value = { ok: true, text: result.message }
      if (result.idempotent) testerName.value = result.case.takeover?.tester ?? testerName.value
    }
    refresh()
  } finally {
    busy.value = false
  }
}

function confirmRetest(): void {
  const result = submitRetest(regNo.value, {
    tester: continueTester.value.trim() || testerName.value.trim() || review.value?.takeover?.tester || '',
    retestDate: retestForm.value.retestDate,
    attenuation: retestForm.value.attenuation,
    conclusion: retestForm.value.conclusion,
    note: retestForm.value.note,
  })
  message.value = { ok: result.ok, text: result.message }
  refresh()
}

onMounted(() => {
  refresh()
  unsubscribe = subscribeCalibration(refresh)
  window.scrollTo(0, 0)
})

onUnmounted(() => {
  unsubscribe?.()
})
</script>

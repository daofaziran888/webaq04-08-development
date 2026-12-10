<template>
  <section class="cal-zone page" data-testid="calibration-zone" :data-device="deviceNo">
    <header class="cal-head">
      <nav class="cal-crumb" aria-label="面包屑">
        <RouterLink to="/">运营概览</RouterLink>
        <span>/</span>
        <RouterLink to="/device">仪器台账</RouterLink>
        <span>/</span>
        <strong data-testid="cal-current-device">{{ deviceNo }}</strong>
      </nav>
      <div class="cal-title-row">
        <h2 class="cal-title">仪器校准区 · {{ deviceNo }} 校准影响看板</h2>
        <span class="badge" :class="currentExpired ? 'badge-danger' : 'badge-ok'" data-testid="device-calibration-badge">
          {{ currentExpired ? '当前校准已过期' : '当前校准有效' }}
        </span>
      </div>
      <p class="cal-sub">按校准批次（校准凭据）看板列出受哪次校准影响的测量；仅测量当日使用过期凭据的批次生成复查待办。</p>
    </header>

    <div class="cal-actionbar">
      <button class="btn" data-testid="select-all-batches" type="button" @click="toggleSelectAll">
        {{ allSelected ? '取消选中两批' : '按登记编号选中 OT-18A / OT-18B' }}
      </button>
      <button
        class="btn primary"
        data-testid="register-selected-open"
        type="button"
        :disabled="selected.size === 0"
        @click="openBatchRegister"
      >
        登记选中项校准凭据（{{ selected.size }}）
      </button>
      <button class="btn primary" data-testid="correct-calibration-open" type="button" @click="openCorrect">
        补校员更正校准记录
      </button>
      <RouterLink class="btn" to="/ot" data-testid="goto-ot-workbench">光时域测试工作台</RouterLink>
      <span class="cal-counts" data-testid="cal-counts">
        台账 <strong>{{ deviceTotal }}</strong> 份 · 过期 <strong class="danger-text">{{ expiredCount }}</strong> 台 · 待复查 <strong class="warn-text">{{ activeReviewCount }}</strong> 笔
      </span>
    </div>

    <p v-if="notice" class="cal-notice" :class="notice.ok ? 'ok' : 'err'" role="status" data-testid="cal-message">
      {{ notice.text }}
    </p>

    <!-- 各批受影响测试的复查入口：固定在看板顶部，390×844 视口下距页首最多 900px -->
    <div class="batch-entry-strip" data-testid="batch-entry-strip">
      <span class="strip-label">各批受影响测试的复查入口（按原登记编号）：</span>
      <RouterLink
        v-for="card in board.cards"
        :key="`strip-${card.regNo}`"
        class="btn primary batch-entry"
        :to="`/ot-review/${card.regNo}`"
        :data-testid="`review-entry-${card.regNo}`"
      >
        {{ card.regNo }} · {{ card.measureDate || '日期待核' }} 复查入口
      </RouterLink>
    </div>

    <!-- 校准影响看板：列 = 校准批次；卡片内也有同编号复查入口 -->
    <div class="kanban-board" data-testid="calibration-kanban" aria-label="受校准影响测量看板">
      <section
        v-for="lane in board.lanes"
        :key="lane.key"
        class="kanban-lane"
        :class="`tone-${lane.tone}`"
        :data-testid="`lane-${lane.key.replace(/[^a-zA-Z0-9_-]/g, '_')}`"
      >
        <header class="lane-head">
          <h3>
            {{ lane.shortTitle }}
            <span class="lane-count">{{ lane.cards.length }} 笔</span>
          </h3>
          <p class="lane-sub">{{ lane.subtitle }}</p>
        </header>
        <div class="lane-cards">
          <article
            v-for="card in lane.cards"
            :key="card.regNo"
            class="measure-card"
            :class="{ 'card-danger': card.needsReview, 'card-ok': card.validity === 'valid' }"
            :data-testid="`measure-card-${card.regNo}`"
          >
            <div class="card-top">
              <label class="card-check">
                <input
                  type="checkbox"
                  :checked="selected.has(card.regNo)"
                  :data-testid="`select-${card.regNo}`"
                  @change="toggleSelect(card.regNo)"
                />
                <span>选中</span>
              </label>
              <button class="reg-title" type="button" :data-testid="`reg-title-${card.regNo}`" @click="openReview(card.regNo)">
                {{ card.regNo }}
              </button>
              <span class="badge" :class="badgeClass(card)" :data-testid="`card-status-${card.regNo}`">
                {{ cardStatusText(card) }}
              </span>
            </div>
            <dl class="card-fields">
              <div><dt>测量日期</dt><dd :data-testid="`measure-date-${card.regNo}`">{{ card.measureDate || '—' }}</dd></div>
              <div><dt>区段 / 读数</dt><dd>{{ card.segment || '—' }}｜{{ card.wavelength || '波长未登记' }}｜衰减 {{ card.attenuation || '—' }}</dd></div>
              <div>
                <dt>所用凭据</dt>
                <dd :data-testid="`credential-display-${card.regNo}`">
                  <template v-if="card.assignment">
                    <code class="cred-code">{{ card.assignment.credentialCode }}</code>
                    <span class="validity-tag" :class="`v-${card.validity}`">{{ validityText(card.validity) }}</span>
                  </template>
                  <span v-else class="muted-text">未登记（台账员待补登）</span>
                </dd>
              </div>
            </dl>
            <p class="card-reason">{{ card.reason }}</p>
            <div class="card-actions">
              <button
                v-if="!reviewFor(card.regNo)"
                class="btn"
                type="button"
                :data-testid="`card-primary-${card.regNo}`"
                @click="cardContextAction(card)"
              >
                {{ primaryLabel(card) }}
              </button>
              <button
                class="btn ghost"
                type="button"
                :data-testid="`register-credential-${card.regNo}`"
                @click="openSingleRegister(card.regNo)"
              >
                登记校准凭据
              </button>
            </div>
          </article>
          <p v-if="!lane.cards.length" class="lane-empty">该校准批次下暂无测量</p>
        </div>
      </section>
    </div>

    <!-- EQ-18 当前校准档案（补校更正后此处显示新凭据；不影响上方快照批次） -->
    <article class="device-hero" data-testid="device-hero">
      <div class="hero-head">
        <div class="hero-id">
          <span class="hero-code" data-testid="hero-device-code">{{ currentDevice?.['仪器编号'] ?? deviceNo }}</span>
          <span class="hero-model">{{ currentDevice?.['仪器型号'] ?? '台账中未找到该仪器' }}</span>
        </div>
      </div>
      <dl class="hero-grid">
        <div><dt>当前校准日期</dt><dd data-testid="device-cal-date">{{ currentDevice?.['校准日期'] || '—' }}</dd></div>
        <div><dt>当前校准凭据</dt><dd data-testid="device-credential" class="cred-code">{{ currentDevice?.['校准凭据'] || '—' }}</dd></div>
        <div><dt>校准有效期至</dt><dd data-testid="device-valid-until">{{ currentDevice?.['校准有效期至'] || '—' }}</dd></div>
        <div><dt>登记编号 / 负责人</dt><dd>{{ currentDevice?.['登记编号'] || deviceNo }} · {{ currentDevice?.['负责人'] || '—' }}</dd></div>
      </dl>
      <p v-if="lastCorrection" class="correction-note" data-testid="last-correction">
        补校更正记录：{{ lastCorrection.at }}，{{ lastCorrection.actor }} 将当前校准更正为
        <code>{{ lastCorrection.after['校准凭据'] }}</code>（{{ lastCorrection.after['校准日期'] }}）。
      </p>
      <p v-else class="correction-note muted-text" data-testid="correction-empty">
        尚无补校更正记录；12 月 8 日补办校准后，补校员可在另页点击「补校员更正校准记录」录入。
      </p>
    </article>

    <div class="cal-toolbar">
      <label class="cal-search-field">
        <span>按仪器编号查找并打开看板</span>
        <input
          v-model="deviceQuery"
          data-testid="cal-device-search"
          placeholder="输入如 EQ-18"
          @keyup.enter="openQueriedDevice"
        />
      </label>
      <button class="btn primary" data-testid="cal-open-device" type="button" @click="openQueriedDevice">打开</button>
      <label class="cal-select-field">
        <span>切换仪器（台账共 {{ deviceTotal }} 份）</span>
        <select v-model="selectDevice" data-testid="device-select" @change="openSelectedDevice">
          <option v-for="device in deviceRows" :key="String(device.id)" :value="String(device['仪器编号'] ?? '')">
            {{ device['仪器编号'] }}
          </option>
        </select>
      </label>
      <RouterLink class="btn" to="/device">返回仪器台账清单</RouterLink>
    </div>

    <p class="board-rule" data-testid="board-rule">
      判定规则：以测量当日凭据有效期为准——OT-18A（2026-12-06）使用 2025-11-20 签发、2026-11-20 到期的旧凭据，属过期批次，发起复查后进入光时域测试工作台；OT-18B（2026-12-09）使用 2026-12-08 补校新凭据，读数合规、无需复查，仍可凭原登记编号查验。
    </p>

    <!-- 凭据登记弹窗：单笔或勾选批量 -->
    <div v-if="credDialog.open" class="modal-backdrop" data-testid="credential-modal">
      <form class="modal cal-modal" @submit.prevent="saveCredentials">
        <h3>登记测量使用的校准凭据</h3>
        <p class="modal-hint">
          按原登记编号逐笔登记；凭据将作为该次测量的快照，之后仪器当前校准被补校更正也不会改写。
        </p>
        <div v-for="reg in credDialog.regs" :key="reg" class="cred-row" :data-testid="`cred-row-${reg}`">
          <label class="cred-field">
            <span>登记编号：<strong>{{ reg }}</strong>（测量日期 {{ regMeasureDate(reg) }}）</span>
            <input
              v-model="credDialog.values[reg]"
              :data-testid="`cred-input-${reg}`"
              list="eq18-credential-options"
              placeholder="选择或输入该测量当日使用的校准凭据编号"
              required
            />
          </label>
          <div class="cred-quick">
            <button type="button" class="btn tiny" :data-testid="`cred-quick-old-${reg}`" @click="credDialog.values[reg] = SCENARIO.oldCredentialCode">
              用旧凭据 {{ SCENARIO.oldCredentialCode }}
            </button>
            <button type="button" class="btn tiny" :data-testid="`cred-quick-new-${reg}`" @click="credDialog.values[reg] = SCENARIO.newCredentialCode">
              用12月8日补校新凭据 {{ SCENARIO.newCredentialCode }}
            </button>
          </div>
          <p class="cred-meta">{{ credentialHint(reg) }}</p>
        </div>
        <datalist id="eq18-credential-options">
          <option :value="SCENARIO.oldCredentialCode">EQ-18 旧校准凭据（2025-11-20 至 2026-11-20，已过期）</option>
          <option :value="SCENARIO.newCredentialCode">EQ-18 12月8日补校凭据（2026-12-08 至 2027-12-08）</option>
          <option v-for="cred in extraCredentialOptions" :key="cred.code" :value="cred.code">{{ cred.title }}</option>
        </datalist>
        <div class="modal-actions">
          <button class="btn" type="button" data-testid="cred-cancel" @click="credDialog.open = false">取消</button>
          <button class="btn primary" type="submit" data-testid="cred-save">保存凭据登记</button>
        </div>
      </form>
    </div>

    <!-- 补校更正弹窗 -->
    <div v-if="correctDialog.open" class="modal-backdrop" data-testid="correct-modal">
      <form class="modal cal-modal" @submit.prevent="saveCorrection">
        <h3>更正 {{ deviceNo }} 当前校准记录（补校）</h3>
        <p class="modal-hint">补校员在另页录入 12 月 8 日补办校准结果；只更新仪器当前校准，不改变任何测量已登记的凭据快照。</p>
        <label class="create-field">
          <span>更正人</span>
          <input v-model="correctDialog.actor" data-testid="correct-actor" placeholder="补校员姓名" />
        </label>
        <label class="create-field">
          <span>补校校准日期</span>
          <input v-model="correctDialog.calibrationDate" type="date" data-testid="correct-date" required />
        </label>
        <label class="create-field">
          <span>新校准凭据编号</span>
          <input v-model="correctDialog.credentialCode" data-testid="correct-credential" list="eq18-new-options" required />
          <datalist id="eq18-new-options">
            <option :value="SCENARIO.newCredentialCode">2026-12-08 补校凭据</option>
            <option :value="SCENARIO.oldCredentialCode">旧凭据（不应作为补校结果）</option>
          </datalist>
        </label>
        <label class="create-field">
          <span>新凭据有效期至</span>
          <input v-model="correctDialog.validUntil" type="date" data-testid="correct-valid-until" />
        </label>
        <label class="create-field">
          <span>更正说明</span>
          <input v-model="correctDialog.note" data-testid="correct-note" placeholder="如：2026-12-08 现场补办校准" />
        </label>
        <div class="modal-actions">
          <button class="btn" type="button" data-testid="correct-cancel" @click="correctDialog.open = false">取消</button>
          <button class="btn primary" type="submit" data-testid="correct-save">确认更正台账</button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  buildDeviceBoard,
  findDeviceByNo,
  validityText,
  SCENARIO,
  type BoardCard,
  type CalibrationCorrection,
  type CredentialAssignment,
  type DeviceBoard,
  type ReviewCase,
} from '@/domain/calibration'
import { checkDeviceCalibration } from '@/domain/cross-module'
import {
  correctDeviceCalibration,
  createReview,
  listCorrections,
  listCredentialAssignments,
  listReviews,
  registerCredential,
  subscribeCalibration,
} from '@/data/calibration-store'

const route = useRoute()
const router = useRouter()

const deviceNo = computed(() => String(route.params.deviceNo ?? SCENARIO.deviceNo))
const deviceQuery = ref('')
const selectDevice = ref(deviceNo.value)

const deviceRows = ref<EntryRow[]>([])
const board = ref<DeviceBoard>({ deviceNo: deviceNo.value, lanes: [], cards: [] })
const assignmentsMap = ref<Record<string, CredentialAssignment>>({})
const reviewsMap = ref<Record<string, ReviewCase>>({})
const corrections = ref<CalibrationCorrection[]>([])
const expiredCodes = ref<Set<string>>(new Set())
const selected = ref<Set<string>>(new Set())
const notice = ref<{ ok: boolean; text: string } | null>(null)

const credDialog = ref<{ open: boolean; mode: 'single' | 'batch'; regs: string[]; values: Record<string, string> }>({
  open: false,
  mode: 'single',
  regs: [],
  values: {},
})

const correctDialog = ref<{
  open: boolean
  actor: string
  calibrationDate: string
  credentialCode: string
  validUntil: string
  note: string
}>({
  open: false,
  actor: '补校员',
  calibrationDate: SCENARIO.supplementalDate,
  credentialCode: SCENARIO.newCredentialCode,
  validUntil: '2027-12-08',
  note: '2026-12-08 补办校准，更正 EQ-18 当前校准记录',
})

let unsubscribe: (() => void) | null = null

const currentDevice = computed(() => findDeviceByNo(deviceRows.value, deviceNo.value) ?? null)
const currentExpired = computed(() => expiredCodes.value.has(deviceNo.value))
const deviceTotal = computed(() => deviceRows.value.length)
const expiredCount = computed(() => expiredCodes.value.size)
const activeReviewCount = computed(
  () => Object.values(reviewsMap.value).filter((review) => review.status !== '已确认').length,
)
const lastCorrection = computed(() => corrections.value[corrections.value.length - 1] ?? null)
const allSelected = computed(
  () => board.value.cards.length > 0 && board.value.cards.every((card) => selected.value.has(card.regNo)),
)
const extraCredentialOptions = computed(() => {
  const codes = new Set<string>([SCENARIO.oldCredentialCode, SCENARIO.newCredentialCode])
  return deviceRows.value
    .filter((row) => String(row['仪器编号'] ?? '') === deviceNo.value)
    .map((row) => ({ code: String(row['校准凭据'] ?? ''), title: `${row['校准日期']} 校准凭据` }))
    .filter((item) => item.code && !codes.has(item.code))
})

function reviewFor(regNo: string): ReviewCase | null {
  return reviewsMap.value[regNo] ?? null
}

function refresh(): void {
  deviceRows.value = listRows('device')
  assignmentsMap.value = listCredentialAssignments()
  reviewsMap.value = listReviews()
  corrections.value = listCorrections(deviceNo.value)
  board.value = buildDeviceBoard(deviceNo.value, listRows('ot'), deviceRows.value, assignmentsMap.value)
  const checks = checkDeviceCalibration(deviceRows.value)
  expiredCodes.value = new Set(
    checks.filter((item) => item.expired).map((item) => String(item.deviceRow['仪器编号'] ?? '')),
  )
}

function badgeClass(card: BoardCard): string {
  const review = reviewFor(card.regNo)
  if (review) {
    if (review.status === '已确认') return 'badge-ok'
    if (review.status === '已接手' || review.status === '复测中') return 'badge-info'
    return 'badge-warn'
  }
  if (card.needsReview) return 'badge-danger'
  if (card.validity === 'valid') return 'badge-ok'
  return 'badge-muted'
}

function cardStatusText(card: BoardCard): string {
  const review = reviewFor(card.regNo)
  if (review) return `复查${review.status}`
  if (card.registrationRequired) return '凭据待登记'
  if (card.needsReview) return '需复查'
  if (card.validity === 'valid') return '合规 · 无需复查'
  return '待判定'
}

function primaryLabel(card: BoardCard): string {
  const review = reviewFor(card.regNo)
  if (review) return review.status === '已确认' ? '查看已确认复测' : '打开复查'
  if (card.registrationRequired) return '登记凭据'
  if (card.needsReview) return '发起复查'
  return '查验合规读数'
}

function cardContextAction(card: BoardCard): void {
  if (card.registrationRequired) {
    openSingleRegister(card.regNo)
    return
  }
  if (card.needsReview) {
    initiateReview(card.regNo)
    return
  }
  void router.push(`/ot-review/${card.regNo}`)
}

function initiateReview(regNo: string): void {
  const result = createReview(regNo, '台账员')
  notice.value = { ok: result.ok, text: result.message }
  refresh()
}

function openReview(regNo: string): void {
  void router.push(`/ot-review/${regNo}`)
}

function openQueriedDevice(): void {
  const code = deviceQuery.value.trim() || SCENARIO.deviceNo
  void router.push(`/calibration/${encodeURIComponent(code)}`)
}

function openSelectedDevice(): void {
  if (selectDevice.value) void router.push(`/calibration/${encodeURIComponent(selectDevice.value)}`)
}

function toggleSelect(regNo: string): void {
  const next = new Set(selected.value)
  if (next.has(regNo)) next.delete(regNo)
  else next.add(regNo)
  selected.value = next
}

function toggleSelectAll(): void {
  if (allSelected.value) {
    selected.value = new Set()
  } else {
    selected.value = new Set(board.value.cards.map((card) => card.regNo))
  }
}

function regMeasureDate(reg: string): string {
  return board.value.cards.find((card) => card.regNo === reg)?.measureDate ?? '—'
}

function credentialHint(reg: string): string {
  const card = board.value.cards.find((item) => item.regNo === reg)
  if (!card) return ''
  if (card.assignment) {
    return `已登记：${card.assignment.credentialCode}（${validityText(card.validity)}）`
  }
  if (reg === SCENARIO.otA) return '提示：12月6日测量时 EQ-18 仍使用 2025-11-20 签发、2026-11-20 到期的旧凭据。'
  if (reg === SCENARIO.otB) return '提示：12月9日测量发生在 12月8日补校之后，应使用新凭据 CAL-EQ18-20261208。'
  return '请核对测量当日仪器校准凭据编号。'
}

function openSingleRegister(regNo: string): void {
  const current = assignmentsMap.value[regNo]?.credentialCode ?? ''
  credDialog.value = { open: true, mode: 'single', regs: [regNo], values: { [regNo]: current } }
  notice.value = null
}

function openBatchRegister(): void {
  const regs = [...selected.value].filter((reg) => board.value.cards.some((card) => card.regNo === reg))
  if (!regs.length) {
    notice.value = { ok: false, text: '请先按登记编号勾选要登记凭据的测量（OT-18A、OT-18B）' }
    return
  }
  const values: Record<string, string> = {}
  for (const reg of regs) values[reg] = assignmentsMap.value[reg]?.credentialCode ?? ''
  credDialog.value = { open: true, mode: 'batch', regs, values }
  notice.value = null
}

function saveCredentials(): void {
  const results = credDialog.value.regs.map((reg) =>
    registerCredential({ regNo: reg, credentialCode: credDialog.value.values[reg] ?? '', registeredBy: '台账员' }),
  )
  const failed = results.filter((item) => !item.ok)
  if (failed.length) {
    notice.value = { ok: false, text: failed[0]?.message || '凭据登记失败' }
    return
  }
  const regs = credDialog.value.regs.join('、')
  credDialog.value.open = false
  notice.value = { ok: true, text: `已按登记编号登记 ${regs} 各自使用的校准凭据，看板已按校准批次归列。` }
  selected.value = new Set()
  refresh()
}

function openCorrect(): void {
  const currentCode = String(currentDevice.value?.['校准凭据'] ?? '')
  const currentDate = String(currentDevice.value?.['校准日期'] ?? '')
  const isOld = currentCode === SCENARIO.oldCredentialCode || currentExpired.value
  correctDialog.value = {
    open: true,
    actor: '补校员',
    calibrationDate: isOld ? SCENARIO.supplementalDate : currentDate || SCENARIO.supplementalDate,
    credentialCode: isOld ? SCENARIO.newCredentialCode : currentCode || SCENARIO.newCredentialCode,
    validUntil: String(currentDevice.value?.['校准有效期至'] || '2027-12-08'),
    note: '2026-12-08 补办校准，更正 EQ-18 当前校准记录',
  }
  notice.value = null
}

function saveCorrection(): void {
  const result = correctDeviceCalibration({
    deviceNo: deviceNo.value,
    calibrationDate: correctDialog.value.calibrationDate,
    credentialCode: correctDialog.value.credentialCode,
    validUntil: correctDialog.value.validUntil,
    actor: correctDialog.value.actor,
    note: correctDialog.value.note,
  })
  if (!result.ok) {
    notice.value = { ok: false, text: result.message }
    return
  }
  correctDialog.value.open = false
  notice.value = { ok: true, text: result.message }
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

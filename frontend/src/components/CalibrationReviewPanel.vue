<template>
  <section class="ot-review-panel" data-testid="ot-review-panel" aria-label="光时域测试校准复查工作台">
    <header class="ot-panel-head">
      <div>
        <h3>校准复查工作台</h3>
        <p>
          仪器补校后，只有<strong>测量当日使用过期凭据</strong>的批次在此生成复查待办；
          可凭原登记编号重新打开复查，已确认的历史复测同样按原登记号留存可查。
        </p>
      </div>
      <RouterLink class="btn" to="/calibration/EQ-18" data-testid="panel-open-zone">仪器校准区看板</RouterLink>
    </header>

    <div class="review-lookup">
      <input
        v-model="lookup"
        data-testid="review-lookup-input"
        placeholder="按原登记编号查找 / 重新打开，如 OT-18A、OT-18B"
        @keyup.enter="goLookup"
      />
      <button class="btn primary" type="button" data-testid="review-lookup-btn" @click="goLookup">
        按登记编号打开
      </button>
    </div>

    <h4 class="panel-subtitle">复查待办（过期凭据批次）</h4>
    <div class="todo-list" data-testid="review-todo-list">
      <article
        v-for="item in activeReviews"
        :key="item.regNo"
        class="todo-card"
        :data-testid="`todo-${item.regNo}`"
      >
        <div class="todo-main">
          <strong class="todo-reg" :data-testid="`todo-reg-${item.regNo}`">{{ item.regNo }}</strong>
          <span class="todo-meta">{{ item.deviceNo }} · 测量日 {{ item.snapshot.measureDate }}</span>
          <span class="todo-cred">原测量凭据快照：<code class="cred-code">{{ item.snapshot.credentialCode }}</code>（旧凭据 · {{ validityText(item.snapshot.validityAtDate) }}）</span>
        </div>
        <span class="badge" :class="item.status === '已接手' || item.status === '复测中' ? 'badge-info' : 'badge-warn'" :data-testid="`todo-status-${item.regNo}`">
          {{ item.status }}
        </span>
        <RouterLink
          class="btn primary"
          :to="`/ot-review/${item.regNo}`"
          :data-testid="`todo-entry-${item.regNo}`"
        >
          {{ item.takeover ? `继续复查 · ${item.regNo}` : `打开复查 · ${item.regNo}` }}
        </RouterLink>
      </article>
      <p v-if="!activeReviews.length" class="empty-state todo-empty" data-testid="todo-empty">
        暂无校准复查待办：补校完成后，仅测量当日使用过期凭据的批次（如 OT-18A）会出现在这里；OT-18B 等合规测量不生成待办。
      </p>
    </div>

    <h4 class="panel-subtitle">已确认的历史复测（按原登记号可查）</h4>
    <div class="history-list" data-testid="review-history-list">
      <RouterLink
        v-for="item in confirmedReviews"
        :key="item.regNo"
        class="history-row"
        :to="`/ot-review/${item.regNo}`"
        :data-testid="`history-review-${item.regNo}`"
      >
        <strong>{{ item.regNo }}</strong>
        <span>{{ item.deviceNo }} · 复测员 {{ item.retest?.tester ?? item.takeover?.tester ?? '—' }} · {{ item.confirmedAt ?? '' }}</span>
        <span class="badge badge-ok">已确认</span>
      </RouterLink>
      <p v-if="!confirmedReviews.length" class="empty-state">暂无已确认历史复测；完成 OT-18A 复测确认后将在此按原登记编号列出。</p>
    </div>

    <h4 class="panel-subtitle">合规测量查验（无需复查）</h4>
    <div class="verify-list" data-testid="compliant-list">
      <RouterLink
        v-for="card in compliantCards"
        :key="card.regNo"
        class="history-row compliant"
        :to="`/ot-review/${card.regNo}`"
        :data-testid="`compliant-entry-${card.regNo}`"
      >
        <strong>{{ card.regNo }}</strong>
        <span>{{ card.measureDate }} · {{ card.deviceNo }} · 衰减 {{ card.attenuation || '—' }}</span>
        <span class="badge badge-ok">合规读数可查验 · 无需复查</span>
      </RouterLink>
      <p v-if="!compliantCards.length" class="empty-state">登记凭据后，测量当日凭据有效的批次会在此列出。</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { listRows } from '@/data/local-store'
import { buildDeviceBoard, validityText, type BoardCard, type ReviewCase } from '@/domain/calibration'
import { listCredentialAssignments, listReviews, subscribeCalibration } from '@/data/calibration-store'

const router = useRouter()
const lookup = ref('')
const reviews = ref<ReviewCase[]>([])
const boardCards = ref<BoardCard[]>([])
let unsubscribe: (() => void) | null = null

const activeReviews = computed(() =>
  Object.values(reviews.value)
    .filter((item) => item.status !== '已确认')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
)
const confirmedReviews = computed(() =>
  Object.values(reviews.value)
    .filter((item) => item.status === '已确认')
    .sort((a, b) => (b.confirmedAt ?? '').localeCompare(a.confirmedAt ?? '')),
)
const compliantCards = computed(() => boardCards.value.filter((card) => card.validity === 'valid'))

function refresh(): void {
  reviews.value = Object.values(listReviews())
  const board = buildDeviceBoard('EQ-18', listRows('ot'), listRows('device'), listCredentialAssignments())
  boardCards.value = board.cards
}

function goLookup(): void {
  const target = lookup.value.trim()
  if (target) void router.push(`/ot-review/${encodeURIComponent(target)}`)
}

onMounted(() => {
  refresh()
  unsubscribe = subscribeCalibration(refresh)
})

onUnmounted(() => {
  unsubscribe?.()
})
</script>

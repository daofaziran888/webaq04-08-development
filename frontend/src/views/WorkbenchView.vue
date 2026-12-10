<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <CalibrationReviewPanel v-if="meta.key === 'ot'" />

    <div v-if="meta.key === 'device'" class="device-zone-banner" data-testid="device-calibration-zone-entry">
      <div>
        <strong>仪器校准区 · 校准影响看板</strong>
        <p>按校准批次列出受影响的光时域测试；EQ-18 于 2026-12-08 补校，12 月 6 日使用旧过期凭据的 OT-18A 纳入复查，12 月 9 日的 OT-18B 合规可查。</p>
      </div>
      <RouterLink class="btn primary" to="/calibration/EQ-18" data-testid="device-zone-eq18-link">
        打开 EQ-18 校准看板
      </RouterLink>
    </div>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">
            <RouterLink
              v-if="meta.key === 'device' && column === '仪器编号'"
              class="device-cal-link"
              :to="`/calibration/${encodeURIComponent(String(row[column] ?? ''))}`"
              :data-testid="`device-cal-link-${row.id}`"
            >
              {{ row[column] ?? '—' }}
            </RouterLink>
            <template v-else-if="meta.key === 'device' && column === '校准日期'">
              <span>{{ row[column] ?? '—' }}</span>
              <span
                v-if="expiredDeviceCodes.has(String(row['仪器编号'] ?? ''))"
                class="badge badge-danger mini-expiry"
                :data-testid="row['仪器编号'] === 'EQ-18' ? 'eq18-expiry-notice' : undefined"
              >
                过期
              </span>
            </template>
            <template v-else>{{ row[column] ?? '—' }}</template>
          </td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="meta.fields.slice(0, 3).includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import { storageKey as entriesStorageKey } from '@/data/local-store'
import { checkDeviceCalibration } from '@/domain/cross-module'
import CalibrationReviewPanel from '@/components/CalibrationReviewPanel.vue'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const route = useRoute()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
// 前三列作为常规筛选，另外始终提供「登记编号」检索，方便现场凭原测量号/仪器号核对。
const filterFields = Array.from(
  new Set([...meta.fields.slice(0, 3), '登记编号'].filter((field) => meta.fields.includes(field))),
)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const expiredDeviceCodes = computed(() => {
  if (meta.key !== 'device') return new Set<string>()
  return new Set(
    checkDeviceCalibration(rows.value)
      .filter((item) => item.expired)
      .map((item) => String(item.deviceRow['仪器编号'] ?? '')),
  )
})
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

function onStorageChange(event: StorageEvent) {
  // 另页更正台账（如补校员更正 EQ-18 校准记录）后回到本页时刷新表格。
  if (event.key === entriesStorageKey()) void reload()
}

onMounted(() => {
  const queryReg = route.query.reg
  if (typeof queryReg === 'string' && queryReg.trim() && meta.fields.includes('登记编号')) {
    filters.value['登记编号'] = queryReg.trim()
  }
  window.addEventListener('storage', onStorageChange)
  void reload()
})

onUnmounted(() => {
  window.removeEventListener('storage', onStorageChange)
})
</script>

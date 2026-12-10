import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'
import CrossModulePanel from '@/views/CrossModulePanel.vue'
import CalibrationZoneView from '@/views/CalibrationZoneView.vue'
import ReviewDetailView from '@/views/ReviewDetailView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/cross-module', name: 'cross-module', component: CrossModulePanel },
    // 仪器校准区：按校准批次看板列出受影响测量；:deviceNo 打开单台仪器（如 EQ-18）
    { path: '/calibration', name: 'calibration-zone', component: CalibrationZoneView },
    { path: '/calibration/:deviceNo', name: 'calibration-device', component: CalibrationZoneView },
    // 光时域测试复查工作台：一律按原登记编号打开（OT-18A / OT-18B）
    { path: '/ot-review/:regNo', name: 'ot-review', component: ReviewDetailView },
    { path: '/review/:regNo', name: 'review-alias', component: ReviewDetailView },
    { path: '/ot/:regNo', name: 'ot-reg', component: ReviewDetailView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

export default router

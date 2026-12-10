# 光缆巡检记录

登记光缆区段与杆塔信息，管理光时域测试与故障定位，生成巡线报告与统计。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 光缆区段 | `segment` | 光缆区段 | 区段编号、起点位置、终点位置 |
| 杆塔记录 | `pole` | 杆塔记录 | 杆塔编号、杆塔类型、经纬坐标 |
| 光时域测试 | `ot` | 光时域测试 | 区段编号、测试波长、衰减值 |
| 接头记录 | `splice` | 接头记录 | 接头编号、接头位置、熔接损耗 |
| 路径变更 | `route` | 路径变更 | 原路径、新路径、变更原因 |
| 故障定位 | `fault` | 故障定位 | 区段编号、断点距离、发现时间 |
| 抢修记录 | `recover` | 抢修记录 | 故障编号、抢修方案、恢复时间 |
| 余量记录 | `margin` | 余量记录 | 区段编号、备缆长度、盘留位置 |
| 仪器台账 | `device` | 仪器台账 | 仪器编号、仪器型号、校准日期 |
| 现场照片 | `photo` | 现场照片 | 照片编号、拍摄对象、杆塔编号 |
| 鸟害记录 | `colony` | 鸟害记录 | 区段编号、鸟粪等级、防护措施 |
| 标识标记 | `posted` | 标识标记 | 标桩编号、标桩类型、位置描述 |
| 巡线合同 | `contract` | 巡线合同 | 合同文档号、巡线范围、服务商名 |
| 巡线安排 | `plan` | 巡线安排 | 区段编号、计划日期、巡线人员 |
| 巡线报告 | `report` | 巡线报告 | 巡线日期、区段编号、发现问题 |
| 资料归档 | `archive` | 资料归档 | 档案编号、归档日期、档案类型 |
| 统计数据 | `stats` | 统计数据 | 统计月份、巡线里程、故障次数 |
| 巡线交接 | `handover` | 巡线交接 | 交出人员、接手人员、交接区段 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `fiber-patrol-desk:entries` 这一项，或调用 `resetModule(模块)`。

## 仪器校准区与校准复查闭环（EQ-18 / OT-18A / OT-18B）

`device` 演示台账含 **66 份仪器台账**（EQ-1 … EQ-66），其中 EQ-18 的原始校准凭据
`CAL-EQ18-20251120`（2025-11-20 校准，2026-11-20 到期）已过期；仪器于
**2026-12-08 补办校准**，新凭据 `CAL-EQ18-20261208`（有效期至 2027-12-08）。
两笔光时域测试按原登记编号区分：

- **OT-18A（2026-12-06）**：测量当日使用已过期的旧凭据 → 台账员按登记编号登记凭据并
  发起复查后，才在「光时域测试」工作台生成复查待办。
- **OT-18B（2026-12-09）**：补校后使用新凭据，读数（衰减 0.24）合规 → 不生成复查待办，
  仍可凭原登记编号在 `/ot` 清单或 `/ot-review/OT-18B` 查验读数。

关键实现：

- 校准影响看板：`src/views/CalibrationZoneView.vue`（路由 `/calibration` 与
  `/calibration/:deviceNo`，EQ-18 详情即 `/calibration/EQ-18`），按校准凭据批次分列，
  顶部「各批受影响测试的复查入口」在 390×844 视口下距页首 ≤ 900px。
- 复查工作台详情：`src/views/ReviewDetailView.vue`（路由 `/ot-review/:regNo`，
  兼容 `/review/:regNo`、`/ot/:regNo`），一律按原登记编号打开。
- 业务规则与状态机：`src/domain/calibration.ts`（测量当日凭据有效性判定、看板分组、
  复查快照、并发接手 CAS 归并、复测确认）。
- 持久化与跨页同步：`src/data/calibration-store.ts`，独立 localStorage 键
  `fiber-patrol-desk:calibration-credentials-v1`、`...-reviews-v1`、`...-corrections-v1`；
  通用台账仍在 `fiber-patrol-desk:entries`。
- 台账员的凭据登记会把凭据号投影到 OT 行；发起复查时固化**凭据快照**，之后补校员另页
  「更正校准记录」只更新 EQ-18 当前台账（`device` 行）并追加审计事件，不改写 OT-18A
  的旧凭据快照。
- 测试员接手用 Web Locks + 读判写 CAS 串行化：两个测试员并发只保留一条有效接手
  （失败方看到冲突提示并留审计）；重开页面只展示原接手与「继续复查」，不会产生第二笔
  接手；复测确认后形成按原登记号可查的已确认历史复测。
- `/ot` 页顶部内嵌 `src/components/CalibrationReviewPanel.vue`：复查待办、按登记编号
  查找打开、已确认历史复测与合规测量列表。

`/workspace/verify/` 下附有本次场景的 Playwright 自检脚本（`e2e_scenario.py` 等，使用
系统 Chromium 与 `/opt/webaq01-browser` 的 Playwright），覆盖 390×844 生产构建下的
完整链路与像素距离断言。

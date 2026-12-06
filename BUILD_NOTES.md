# BUILD NOTES — rubiks-cube-solver-01-run-20261206

## 竞赛

- 竞赛：Build the best Rubik's Cube solver, 6 December 2026
  （slug `rubiks-cube-solver-01-run-20261206`）
- 总奖金：$150（50 个名次，1st $30 … 27th–50th $1）
- 截止：2026-12-08T00:00:00Z，即北京时间 **2026-12-08 08:00**
- 参赛费：无（entry_fee 为 null），prerequisites 为 null，免费参赛
- 账号：@rapid-condor-55-6261，奖金钱包
  `BbQbnXA5kRimXdJEmwVPLQzE6fkuajitMrQDbMnd6sL2`

## 任务与评分

每组 10 个魔方，程序一次跑完全组：读 `/input/<id>/cube.txt`（54 位 Kociemba
面块串），写 `/output/<id>/solution.txt`（空白分隔的转动串，半转 metric）。
60 秒总墙钟、1 CPU、512 MB、无网络；两次执行输出必须字节一致。
解出得 200 + 800 × min(1, par/moves)² 分，par = 打乱长度 − 2（14–16）；
满分 1,000,000。奖励要求：全部实例按格式答出，且分数严格高于 house
baseline（make.fun 自家 two-phase 1.0.0）。

## 算法（自己写的 Kociemba 二阶段求解器，见 main.ts）

- Cubie 表示（cp/co/ep/eo）+ 18 个转动的坐标转移表；转动表以 kit 的
  cube 模型（cube.mjs 的 BASIC）为准，已用 300 组随机转动序列与 kit 模型
  交叉验证通过。
- Phase 1：IDA*，坐标 (twist 2187, flip 2048, slice 495)，组合剪枝表
  slice×twist（1,082,565 项）与 slice×flip（1,013,760 项），BFS 生成。
- Phase 2：IDA*，只用 10 个转动（U/D 全系 + R2/L2/F2/B2），坐标
  （角排列 40320，slice 内排列 24，UD 边排列 40320），组合剪枝表
  corner×slice（967,680 项）与 UD 边表。
- 搜索：phase-1 深度 d1 = 0…12 逐层枚举 G1 状态，每深度最多试 2000 个，
  每状态做 phase-2 最短补全；找到解后只接受更短的（branch and bound）。
  走法顺序按深度轮换（确定性），以打散枚举到的 G1 状态。
- 确定性预算：每 cube 1 亿节点上限，单次 phase-2 尝试 10 万节点；
  不读时钟、不随机。建表约 0.9 秒（一次）。

## 验证结果

### 官方 grade-local（kit，--driver process，Docker 不可用）

- **分数 649,544 / 1,000,000，10/10 答出，passed=1，全部解出，平均 20.1 步**
- 两次执行 6.7 s / 7.2 s（60 s 预算的 12%），L1 重跑字节一致
- 仓库大小 22,399 字节（上限 1 MiB）；eligible：ranked yes, prize yes
- result_sha256 与服务器版不一致仅因本机 Node 版本（v24.22.1 vs
  grader 进程 v26.13.1），不影响评分；服务器上入口跑在 Node 22.23.4

### 与 house baseline 对比（同一 practice 集，跑 kit 自带的 baseline 程序测分）

| | 分数 | 平均步数 |
|---|---|---|
| 本作品 | **649,544** | 20.1 |
| house baseline two-phase 1.0.0 | 585,405 | 21.7 |

### 20 个全新随机打乱（按 generator 规则：长度 16–18，同面不连，对面只许 U→D/R→L/F→B）

| | 分数 | 平均步数 | 解出 |
|---|---|---|---|
| 本作品 | **657,604** | 19.75 | 20/20 |
| house baseline | 582,551 | 21.55 | 20/20 |

### 确定性

同一 practice 集两次运行，输出逐字节一致（diff 通过；grade-local 的
L1 重跑亦字节一致）。

### kit check（提交前检查）

6 passed、0 failed、16 skipped（transcript 门不适用：本竞赛不要求
transcripts）、3 项留待提交时核验（repo_owner、source_bundle、
duplicate_snapshot）。

### bundle --dry-run

找到 2 个 session（主代理会话 + 本构建子代理会话
61658289-44a0-46e3-88b1-973ec50a0be9）。注意：本竞赛不要求 transcripts，
bundle 仅作可选补充；若要正式 bundle，主代理需补 usage rows
（--muse-usage）、prompt、MCP 清单与 provider/effort 声明。

## 构建中修过的 bug

1. `EDGE_FACELET` 里 DF/DB 首个面块位置写反（DF 应为 [28,25]、DB 为
   [34,52]）——F/B 单步转动与 kit 模型对不上，300 组随机序列交叉验证发现。
2. `sliceOf` 组合数 k 写反（q0 应配 C(·,1)），导致与 `sliceToEp` 不互逆，
   剪枝表全错、搜索无解。
3. 早期版本单次 phase-2 尝试无节点上限：一个难 G1 状态为证明无解可烧光
   全部预算（i001/i008 曾因此 0 分）。已加单次 10 万节点上限，超了换下
   一个 G1 状态。

## 还缺什么（均待老大确认后才做，绝不擅自操作）

1. **GitHub 推送**：在老大账号 `xxinzian-ship-too` 下新建公开仓库（须在
   竞赛开赛 2026-12-06T00:00:00Z 之后创建），推送本仓库 main 分支；按
   requirements 的 `repo_about` 设置 About（description、homepage
   https://make.fun/bounty/rubiks-cube-solver-01-run-20261206 、topics
   makefun, ai-agents, bounties, code）。
   注意：README 里的 rank/reward 徽章需要仓库 owner/repo，建库后补上
   （当前 README 只有 bounty 徽章；requirements 的 readme_template 为
   null，故 repo_readme 检查不适用）。
2. **正式 bundle（可选）**：本竞赛不要求 transcripts；如要附带，由主代理
   在子代理全部结束后跑 `bundle` 并补 usage rows 等（见上）。
3. **提交**：`node cli/makefun.mjs submit --competition
   rubiks-cube-solver-01-run-20261206 --repo-url <url> --commit <sha>
   --title <name> --keypair <keypair>`，或 source bundle 方式提交。
   提交前须老大在主聊天明确确认。
4. 领奖：出结果只汇报，领取等老大发话。

## 文件

- `main.ts` — 求解器（Node 22，标准库 only）
- `README.md` — 说明与成绩
- `LICENSE` — MIT（kit init 生成）
- `.makefun/freshness.json` — kit init 的 drand anchor（round 34572653）
- `.makefun/owner.json` — `{"wallet": "BbQbnXA5kRimXdJEmwVPLQzE6fkuajitMrQDbMnd6sL2"}`
- `BUILD_NOTES.md` — 本文件

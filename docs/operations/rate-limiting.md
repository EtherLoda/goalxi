# 限流 / 熔断 / 降级 — P0 基础版

> 状态：已实现（P0），未经生产流量验证。设计目标是`挡滥用`，不是`精确配额`；
> 未上线阶段宁可放宽，也不要误伤正常玩家。

## 1. 分层

| 层 | 位置 | 职责 |
|---|---|---|
| 边缘 | Cloudflare | 吸收体积攻击、WAF、凭证接口的粗粒度封禁 |
| 入口 | `docker/nginx/default.conf` | 每 IP 的 r/s 与并发连接上限；**写入真实客户端 IP** |
| 应用 | `api/src/common/resilience/` | 路由感知的窗口限流（Redis 共享计数） |
| 客户端 | `web/src/lib/api.ts` | 15s 超时、GET 单次重试、429/503 分类处理 |

**顺序很重要**：`ReadinessGuard → AppThrottlerGuard → AuthGuard`。
限流必须在鉴权之前——否则带无效 token 的洪水仍会打到 Redis（会话黑名单）和 Postgres。

## 2. 应用层（NestJS）

实现文件：

- `api/src/common/resilience/resilience.module.ts` — `ThrottlerModule.forRootAsync`，两个窗口
- `api/src/common/resilience/redis-throttler.storage.ts` — Redis Lua 原子计数 + 内存兜底
- `api/src/common/resilience/app-throttler.guard.ts` — tracker / 429 / socket.io 跳过
- `api/src/exceptions/rate-limit.exception.ts` — 带 `retryAfterSeconds` 的 429
- `api/src/filters/global-exception.filter.ts` — 输出 `Retry-After` 头

### 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `RATE_LIMIT_ENABLED` | 未设置（=开启） | 设为 `false` 关闭全部应用层限流（压测/e2e） |
| `RATE_LIMIT_PER_MINUTE` | 100 | 全局短窗口次数 |
| `RATE_LIMIT_PER_MINUTE_TTL_MS` | 60000 | 全局短窗口长度 |
| `RATE_LIMIT_PER_HOUR` | 1000 | 全局长窗口次数 |
| `RATE_LIMIT_PER_HOUR_TTL_MS` | 3600000 | 全局长窗口长度 |
| `RATE_LIMIT_BLOCK_MS` | 30000 | 超限后的封禁时长 |

### 生效的路由

| 路由 | 限额 | 窗口 |
|---|---|---|
| 其余全部 API | 100 | 60s |
| `POST /auth/email/login` | 10 | 60s |
| `POST /auth/email/register` | 5 / 20 | 60s / 24h |
| `POST /auth/forgot-password` | 3 | 10min |
| `POST /auth/reset-password` | 5 | 10min |
| `POST /auth/verify/email/resend` | 3 | 10min |
| `POST /auth/refresh` | 30 | 60s |

新增路由想单独限流时，在 handler 上加：

```ts
@Throttle({ short: { limit: 10, ttl: 60_000, blockDuration: 60_000 } })
```

key 必须叫 `short` 或 `long`（与 `resilience.module.ts` 里的 `name` 一致），否则不生效。

### 降级

Redis 不可用（未连接 / 命令超时 / 报错）时，`RedisThrottlerStorage` 自动降级到进程内计数：

- 请求**不会**因为限流组件而 500；
- 多副本时每个进程各算各的（比没有强，但严格性下降）；
- 每分钟最多打一条 warn 日志。

## 3. nginx

```
limit_req_zone $binary_remote_addr zone=api_general:10m rate=20r/s;
limit_req_zone $binary_remote_addr zone=api_auth:10m    rate=2r/s;
limit_conn_zone $binary_remote_addr zone=conn_per_ip:10m;
```

- `/api/`：`burst=40 nodelay`
- `/api/v*/auth/`：`burst=5 nodelay`（更严格的独立 zone）
- `/socket.io/`：只限并发连接（`limit_conn 10`），**不能**用 `limit_req`——长连接不是请求
- 超限状态码改成 **429**（默认是 503，语义错误），并通过 `map` 只给 429/502/503/504 加 `Retry-After`
- `X-Forwarded-For` 用 `$remote_addr` **覆盖**（不能用 `$proxy_add_x_forwarded_for`，否则客户端可伪造）

### 真实 IP（关键）

```
set_real_ip_from <Cloudflare 段>;

real_ip_header CF-Connecting-IP;
real_ip_recursive on;
```

Nest 侧配了 `app.getHttpAdapter().getInstance().set('trust proxy', 1)`。

**配错的后果**：所有请求都是同一个 IP → 所有限流桶合并 → 一个用户的突发会锁死全站。
上线前必须验证（见 §6 第 1 条）。

> 如果使用 Cloudflare Tunnel（cloudflared 与 nginx 同网络），还要取消注释
> `set_real_ip_from 10.0.0.0/8` 等私有网段；**前提是源站端口已不对公网开放**，
> 否则任何直连客户端都能伪造 `CF-Connecting-IP`。

## 4. Cloudflare（控制台手工配置，不在代码里）

1. **锁源站**（最重要）：Cloudflare Tunnel，或 Authenticated Origin Pulls + 防火墙只放行
   [Cloudflare 段](https://www.cloudflare.com/ips/)。否则攻击者绕过 CF 直连源站，CF 上的
   所有规则都失效。
2. SSL/TLS 模式：Full (strict)。
3. Rate limiting（免费版通常只有 1 条规则）：`POST /api/v1/auth/*` → 10 次/10s/IP → block 60s。
4. WAF 托管规则：开启 OWASP 核心规则集。
5. Bot Fight Mode：开启；注意它会误伤脚本化的 API 客户端。
6. Cache Rules：`/api/*` 与 `/socket.io/*` **bypass**，避免缓存污染。
7. `/health` 不要暴露到公网。

## 5. 超时（与限流配套，缺一不可）

| 位置 | 值 | 作用 |
|---|---|---|
| Postgres `statement_timeout` | 10s | 单条 SQL 上限 |
| Postgres `idle_in_transaction_session_timeout` | 10s | 事务挂起上限 |
| Postgres `connectionTimeoutMillis` | 3s | 等连接池槽位 |
| api 连接池 | 25（`DATABASE_MAX_CONNECTIONS`） | 多副本时不打爆 200 连接 |
| Redis `commandTimeout` | 500ms | 网络黑洞时快速失败 |
| R2 上传 | 10s `AbortSignal.timeout` | 对象存储挂起 |
| Web `fetch` | 15s | 页面不会被永久挂住 |

前端策略：`GET/HEAD` 在网络错误或 502/503/504 时重试 **1 次**；`POST` 永不重试。

## 6. 上线前验证清单

```bash
# 0) nginx 语法
docker run --rm -v "$PWD/docker/nginx/default.conf:/etc/nginx/conf.d/default.conf:ro" \
  --add-host web:127.0.0.1 --add-host api:127.0.0.1 nginx:1.27-alpine nginx -t

# 1) 真实 IP / 不是同一个桶：连续 11 次登录 → 第 11 次应是 429
for i in $(seq 1 11); do
  curl -s -o /dev/null -w "%{http_code} " -X POST https://<域名>/api/v1/auth/email/login \
    -H 'Content-Type: application/json' \
    -d '{"email":"nobody@example.com","password":"wrong-password"}'
done; echo
# 期望：前 10 个 401/400，第 11 个 429；用另一台设备/另一个出口再登录应仍是 401（证明没有全站锁死）

# 2) 伪造 XFF 无效：换一个伪造头再来一轮，仍应 429
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://<域名>/api/v1/auth/email/login \
  -H 'X-Forwarded-For: 1.1.1.1' -H 'Content-Type: application/json' \
  -d '{"email":"nobody@example.com","password":"wrong-password"}'

# 3) 429 带 Retry-After
curl -sD - -o /dev/null -X POST https://<域名>/api/v1/auth/email/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"nobody@example.com","password":"wrong-password"}' | grep -i retry-after
```

降级演练（预发环境）：

- `docker compose stop redis`：已登录用户仍可浏览；限流走内存兜底；注册接口不返回 500
  （缓存/队列失败只 warn）。登出黑名单在此期间不生效（fail-open）。
- `docker compose stop db`：约 15s 内 `/health` 返回 503，业务接口 503；恢复后自动恢复。
- 把 R2 endpoint 改错：上传接口约 10s 后失败，不应拖住其他请求。

## 7. 已知限制（P1/P2）

- **只有 IP 维度**：同一 NAT / 校园网 / 公司出口共享配额。P1 再引入鉴权后的 userId 维度。
- **没有熔断器**：R2 只有超时，没有 5 次失败/30s 的半开熔断。
- **内存兜底是每副本独立的**：多副本时实际限额 = 单副本限额 × 副本数。
- **没有告警**：429 计数、Redis 降级目前只有日志。
- **Cloudflare 规则未 IaC 化**：控制台手工维护。
- socket.io 长轮询完全跳过应用层限流，只靠 nginx 并发连接数与应用内 live-match 限流。

## 8. 验证记录（2026-11-13，本地）

- `nginx -t`（nginx:1.27-alpine 挂载本仓库 `docker/nginx/default.conf`）：
  `syntax is ok` / `test is successful`。
- Redis Lua（redis:7-alpine，limit=2 / ttl=60s / block=30s，连续 5 次）：
  `1 60 0 0` → `2 60 0 0` → `3 30 1 30` → 之后保持封禁，说明封禁与窗口重置语义正确。
- `npx jest src/common/resilience --runInBand`：11 passed（Lua 结果映射、Redis 降级、降级下仍封禁、
  socket.io 跳过、tracker、429+Retry-After、模块 DI 装配）。
- `npx tsc --noEmit`：api / web 均 0 error；`src/api/auth` 既有 44 个用例全绿。
- **仍未验证**：§6 中依赖真实 Cloudflare 链路与容器栈的项（真实 IP、伪造 XFF、停机演练）。
  这些只能在预发/生产环境做，上线前必须逐条过一遍。

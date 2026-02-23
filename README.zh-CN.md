<p align="center">
  <h1 align="center">MaxError</h1>
  <p align="center">企业级 Node.js 错误处理方案</p>
  <p align="center">结构化 · 自动脱敏 · 限流保护 · 可观测</p>
</p>

<p align="center">
  <a href="./README.md">English</a> | <a href="./README.zh-CN.md">中文</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%3E%3D18.0.0-brightgreen" alt="node version" />
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="license" />
  <img src="https://img.shields.io/badge/tests-135%20passed-success" alt="tests" />
  <img src="https://img.shields.io/badge/coverage-high-brightgreen" alt="coverage" />
  <img src="https://img.shields.io/badge/version-1.0.0-orange" alt="version" />
  <img src="https://img.shields.io/badge/ESM-only-yellow" alt="ESM" />
  <img src="https://img.shields.io/badge/zero%20deps-in%20core-blueviolet" alt="zero deps" />
</p>

---

## 为什么选择 MaxError？

在生产环境中，仅靠 `try/catch` 远远不够。你需要：

- **结构化错误** — 不只是字符串，而是包含类别、级别、状态码、上下文和时间戳的对象
- **敏感数据保护** — 密码、令牌、银行卡号绝不能泄露到日志中
- **日志风暴防护** — 一个上游服务故障可能每分钟产生数百万条相同错误
- **可观测性** — 按类别、状态码、级别、时间维度统计错误
- **标准化错误码** — 微服务间统一的错误契约
- **Express 集成** — 结构化 JSON 错误响应 + traceId 链路追踪

MaxError 用一个零外部依赖的类（核心库）解决了以上所有问题。它继承自原生 `Error`，可以在任何使用 Error 的地方无缝替换。

## 架构概览

```
┌─────────────────────────────────────────────────────────────────┐
│                        MaxError 实例                            │
├─────────────┬──────────────┬──────────────┬────────────────────┤
│  构造函数    │   handle()   │  恢复策略    │   错误链            │
│  ─ 脱敏      │   ─ 限流     │  ─ 重试      │   ─ setCause()     │
│  ─ 聚合      │     检查     │  ─ 最大      │   ─ getErrorChain()│
│  ─ 统计      │   ─ 日志     │    重试次数  │                    │
│  ─ 指纹生成  │   ─ 响应     │              │                    │
├──────────────┴──────────────┴──────────────┴────────────────────┤
│                       静态服务                                   │
├──────────┬───────────┬────────────┬──────────┬─────────────────┤
│ 错误码   │ 限流器    │ 脱敏器     │ 聚合器   │ Express         │
│ 注册表   │ (滑动     │ (深度      │ (LRU     │ 中间件          │
│          │  窗口)    │  递归)     │  去重)   │ (错误处理,      │
│          │           │            │          │  traceId)       │
├──────────┴───────────┴────────────┴──────────┴─────────────────┤
│                    统计与持久化                                   │
│   ─ byCategory / byStatusCode / byLevel / byTime              │
│   ─ 文件或数据库存储，带防抖                                      │
├────────────────────────────────────────────────────────────────┤
│                    多通道日志                                     │
│   ─ 控制台（彩色）/ 文件（自动轮转）/ 远程（HTTP）                  │
└────────────────────────────────────────────────────────────────┘
```

## 特性一览

| 特性             | 说明                                                                        |
| ---------------- | --------------------------------------------------------------------------- |
| 🏷️ 错误码体系     | 注册业务错误码（`AUTH_001`、`DB_002`），通过 `MaxError.fromCode()` 创建错误 |
| 🔒 自动脱敏       | 深度递归过滤密码、令牌、邮箱、手机号、银行卡号                              |
| 🚦 错误限流       | 基于指纹的滑动窗口限流，防止日志风暴                                        |
| 📊 错误聚合       | 基于指纹的去重，LRU 淘汰策略，追踪出现次数                                  |
| 🔌 Express 中间件 | 一行代码接入错误处理 + traceId 注入                                         |
| 📈 统计持久化     | 多维度统计（类别/状态码/级别/时间），支持文件或数据库持久化                 |
| 🔄 恢复策略       | 可配置的重试策略，支持最大重试次数                                          |
| ⛓️ 错误链         | 通过 `setCause()` 保留根因，`getErrorChain()` 追溯完整链路                  |
| 🎯 错误过滤       | 按类别、级别、状态码过滤错误                                                |
| 📝 多通道日志     | 控制台（彩色）、文件（带轮转）、远程 HTTP                                   |
| ⏱️ 性能指标       | 采集操作耗时和时间数据                                                      |
| 🌐 网络响应       | HTTP 错误自动返回结构化 JSON 响应                                           |

## 安装

```bash
git clone https://github.com/user/max-error.git
cd max-error
pnpm install
```

## 快速开始

```js
import { MaxError, ErrorCategory, ErrorLevel } from './js/MaxError.js';

// 创建结构化错误
const error = new MaxError(
    '用户查询失败',                // 自定义消息
    'User not found: u_123',      // 原始消息
    404,                          // 状态码
    { userId: 'u_123' },         // 详情（自动脱敏）
    {
        category: ErrorCategory.DATABASE,
        level: ErrorLevel.ERROR,
        captureTimestamp: true,
        captureStackTrace: true,
        captureContext: true,
        initialContext: { sessionId: 'sess_abc' },
    }
);

// 处理：记录日志 + 可选 HTTP 响应
error.handle(null, 'quote', { type: 'iso' });
```

控制台输出：
```
 2025-01-15T08:30:00.000Z|MaxError  {
  time: '2025-01-15T08:30:00.000Z',
  message: '用户查询失败',
  originalMessage: 'User not found: u_123',
  statusCode: 404,
  details: { userId: 'u_123' },
  category: 'database',
  level: 3,
  timestamp: 1736930400000,
  context: { sessionId: 'sess_abc', timestamp: 1736930400000 },
  errorFile: { fileName: 'app.js', lineNumber: 12, columnNumber: 15 }
}
```

## API 参考

### 构造函数

```js
new MaxError(message, originalMessage, statusCode, details, options)
```

| 参数              | 类型     | 默认值 | 说明                                 |
| ----------------- | -------- | ------ | ------------------------------------ |
| `message`         | `string` | `null` | 自定义显示消息                       |
| `originalMessage` | `string` | —      | 原始错误消息（作为 `Error.message`） |
| `statusCode`      | `number` | —      | HTTP 状态码                          |
| `details`         | `object` | `{}`   | 错误详情（启用脱敏时自动处理）       |
| `options`         | `object` | `{}`   | 配置选项（见下表）                   |

#### Options 选项

| 选项                 | 类型      | 默认值     | 说明                             |
| -------------------- | --------- | ---------- | -------------------------------- |
| `category`           | `string`  | `'system'` | 错误类别（来自 `ErrorCategory`） |
| `level`              | `number`  | `3`        | 错误级别（来自 `ErrorLevel`）    |
| `captureStackTrace`  | `boolean` | 配置值     | 捕获文件名、行号、列号           |
| `captureTimestamp`   | `boolean` | 配置值     | 附加 `Date.now()` 时间戳         |
| `captureEnvironment` | `boolean` | 配置值     | 捕获 `NODE_ENV`                  |
| `captureContext`     | `boolean` | 配置值     | 启用上下文对象                   |
| `captureMetrics`     | `boolean` | 配置值     | 启用性能指标采集                 |
| `initialContext`     | `object`  | `{}`       | 初始上下文键值对                 |

### 静态方法

| 方法                                           | 返回值         | 说明                                  |
| ---------------------------------------------- | -------------- | ------------------------------------- |
| `MaxError.fromCode(code, details?, options?)`  | `MaxError`     | 通过错误码创建错误                    |
| `MaxError.registerErrorCode(code, definition)` | `void`         | 注册单个错误码                        |
| `MaxError.registerErrorCodes(registry)`        | `void`         | 批量注册错误码                        |
| `MaxError.getAllErrorCodes()`                  | `Map`          | 获取所有已注册错误码（运行时 + 配置） |
| `MaxError.getErrorCodeDefinition(code)`        | `object\|null` | 获取指定错误码定义                    |
| `MaxError.loadConfig(config)`                  | `void`         | 合并新配置                            |
| `MaxError.sanitize(data)`                      | `*`            | 手动脱敏任意数据                      |
| `MaxError.isRateLimited(fingerprint)`          | `boolean`      | 检查指纹是否被限流                    |
| `MaxError.generateFingerprint(error)`          | `string`       | 生成错误指纹                          |
| `MaxError.aggregate(error, fingerprint)`       | `object`       | 记录错误到聚合窗口                    |
| `MaxError.getAggregation(fingerprint?)`        | `object\|Map`  | 获取聚合统计                          |
| `MaxError.expressMiddleware(options?)`         | `function`     | Express 错误处理中间件                |
| `MaxError.expressRequestContext()`             | `function`     | Express traceId 注入中间件            |
| `MaxError.resetStats()`                        | `void`         | 清空所有统计、限流和聚合数据          |
| `MaxError.saveStats()`                         | `Promise`      | 持久化统计到文件或数据库              |
| `MaxError.initializeStats(forceRefresh?)`      | `Promise`      | 从存储加载统计                        |
| `MaxError.cleanup()`                           | `Promise`      | 优雅关闭（保存 + 停止定时器）         |

### 实例方法

| 方法                                            | 返回值             | 说明                         |
| ----------------------------------------------- | ------------------ | ---------------------------- |
| `handle(res?, typeTime, eventTime, options?)`   | `void`             | 记录日志，可选发送 HTTP 响应 |
| `addContext(key, value)`                        | `this`             | 添加上下文键值对             |
| `getContext(key)`                               | `*`                | 获取上下文值                 |
| `setCause(error)`                               | `this`             | 设置错误原因（链式）         |
| `getErrorChain()`                               | `Array`            | 获取完整因果链               |
| `collectMetrics(operation, startTime, endTime)` | `this`             | 记录性能指标                 |
| `registerRecovery(fn, maxAttempts?)`            | `this`             | 注册重试策略                 |
| `attemptRecovery()`                             | `Promise<boolean>` | 执行一次恢复尝试             |
| `matchesFilter(filter)`                         | `boolean`          | 检查是否匹配过滤条件         |
| `getDate(type, eventTime)`                      | `string\|number`   | 格式化当前时间               |

### 实例属性

| 属性                | 类型      | 说明                                 |
| ------------------- | --------- | ------------------------------------ |
| `customMessage`     | `string`  | 自定义显示消息                       |
| `originalMessage`   | `string`  | 原始错误消息                         |
| `statusCode`        | `number`  | HTTP 状态码                          |
| `details`           | `object`  | 错误详情（已脱敏）                   |
| `category`          | `string`  | 错误类别                             |
| `level`             | `number`  | 错误级别                             |
| `fingerprint`       | `string`  | 错误指纹（用于去重）                 |
| `rateLimited`       | `boolean` | 是否被限流                           |
| `aggregationCount`  | `number`  | 该错误已出现次数                     |
| `isFirstOccurrence` | `boolean` | 是否首次出现                         |
| `errorCode`         | `string`  | 业务错误码（通过 `fromCode` 创建时） |
| `timestamp`         | `number`  | 创建时间戳（如已捕获）               |
| `environment`       | `string`  | NODE_ENV 值（如已捕获）              |
| `context`           | `object`  | 上下文对象（如已捕获）               |
| `metrics`           | `object`  | 性能指标（如已捕获）                 |
| `fileName`          | `string`  | 源文件（如已捕获堆栈）               |
| `lineNumber`        | `number`  | 源代码行号（如已捕获堆栈）           |
| `columnNumber`      | `number`  | 源代码列号（如已捕获堆栈）           |

## 错误码体系

在应用中统一定义和复用业务错误码：

```js
// 注册错误码
MaxError.registerErrorCodes({
    AUTH_001: { message: '用户未登录',     statusCode: 401, category: 'authentication', level: 2 },
    AUTH_002: { message: '令牌已过期',     statusCode: 401, category: 'authentication', level: 2 },
    DB_001:  { message: '数据库连接失败',  statusCode: 500, category: 'database',       level: 4 },
    BIZ_001: { message: '余额不足',       statusCode: 400, category: 'business',       level: 2 },
});

// 通过错误码创建错误
const error = MaxError.fromCode('AUTH_001', { endpoint: '/api/orders' });
console.log(error.statusCode);    // 401
console.log(error.category);      // 'authentication'
console.log(error.errorCode);     // 'AUTH_001'

// 也可以在 MaxError.config.js → errorCodes.registry 中定义
// 加载配置时会自动注册
```

## 敏感信息脱敏

日志输出前自动过滤敏感字段和模式：

```js
const error = new MaxError('支付失败', 'err', 500, {
    username: 'zhangsan',
    password: 'secret123',           // → '******'
    card: '6222021234567890123',     // → '***CARD***'
    contact: 'zhangsan@example.com', // → '***EMAIL***'
    phone: '13812345678',            // → '***PHONE***'
    nested: {
        token: 'abc123',            // → '******'（深度递归）
        data: {
            ssn: '123-45-6789',     // → '******'
        }
    }
});

// 手动脱敏
const clean = MaxError.sanitize({ password: 'x', email: 'a@b.com' });
```

脱敏配置项：

| 选项              | 类型                          | 说明                                     |
| ----------------- | ----------------------------- | ---------------------------------------- |
| `enabled`         | `boolean`                     | 启用/禁用自动脱敏                        |
| `fields`          | `string[]`                    | 需要脱敏的字段名（不区分大小写）         |
| `patterns`        | `Array<{regex, replacement}>` | 正则脱敏规则                             |
| `replacement`     | `string`                      | 默认替换文本（`'******'`）               |
| `customSanitizer` | `function\|null`              | 自定义脱敏函数 `(data) => sanitizedData` |

## 错误限流

滑动窗口限流器，防止同一错误引发日志风暴：

```js
MaxError.loadConfig({
    rateLimiting: {
        enabled: true,
        windowMs: 60000,       // 1 分钟窗口
        maxPerWindow: 10,      // 每个指纹最多 10 次
        onRateLimited: (fingerprint, count) => {
            console.warn(`已限流: ${fingerprint}（窗口内 ${count} 次）`);
        },
    },
});

// 超出限制的错误在 handle() 中自动跳过
for (let i = 0; i < 20; i++) {
    const err = new MaxError('相同错误', 'msg', 500, {});
    err.handle(null, 'quote', { type: 'iso' });
    // 只有前 10 个会实际输出日志
}
```

| 选项            | 类型             | 默认值  | 说明                                  |
| --------------- | ---------------- | ------- | ------------------------------------- |
| `enabled`       | `boolean`        | `false` | 启用限流                              |
| `windowMs`      | `number`         | `60000` | 滑动窗口大小（毫秒）                  |
| `maxPerWindow`  | `number`         | `100`   | 每个指纹每窗口最大次数                |
| `onRateLimited` | `function\|null` | `null`  | 限流回调 `(fingerprint, count) => {}` |

## 错误聚合

基于指纹的错误去重，追踪出现次数：

```js
MaxError.loadConfig({
    aggregation: {
        enabled: true,
        windowMs: 60000,
        maxFingerprints: 1000,    // 超出时 LRU 淘汰
        onAggregated: (fingerprint, count, firstError) => {
            if (count % 100 === 0) {
                notify(`错误 ${fingerprint} 已累计 ${count} 次！`);
            }
        },
    },
});

const err1 = new MaxError('数据库超时', 'timeout', 500, {});
const err2 = new MaxError('数据库超时', 'timeout', 500, {});
console.log(err2.aggregationCount);  // 2
console.log(err2.isFirstOccurrence); // false

// 查询聚合数据
const agg = MaxError.getAggregation(err1.fingerprint);
console.log(agg.count);  // 2
```

## Express 中间件

一行代码接入 Express 应用：

```js
import express from 'express';
import { MaxError } from './js/MaxError.js';

const app = express();

// 1. 注入 traceId 到每个请求
app.use(MaxError.expressRequestContext());

// 2. 业务路由
app.get('/api/users/:id', (req, res) => {
    throw MaxError.fromCode('USER_NOT_FOUND', { userId: req.params.id });
});

// 3. 错误处理中间件（必须放在最后）
app.use(MaxError.expressMiddleware({
    exposeDetails: process.env.NODE_ENV !== 'production',
    onError: null,  // 或自定义处理: (error, req, res) => {}
}));

app.listen(3000);
```

响应格式：
```json
{
    "success": false,
    "error": {
        "message": "用户不存在",
        "code": "USER_NOT_FOUND",
        "category": "database"
    }
}
```

开发环境（`exposeDetails: true`）：
```json
{
    "success": false,
    "error": {
        "message": "用户不存在",
        "code": "USER_NOT_FOUND",
        "category": "database",
        "details": { "userId": "123" },
        "stack": "MaxError: 用户不存在\n    at ..."
    }
}
```

## 恢复策略

为可恢复的错误注册自动重试逻辑：

```js
const error = new MaxError('服务不可用', 'timeout', 503, {});

error.registerRecovery(async () => {
    const response = await fetch('https://api.example.com/health');
    if (!response.ok) throw new Error('仍然不可用');
}, 3); // 最多重试 3 次

let recovered = false;
while (!recovered && error.recovery.attempts < error.recovery.maxAttempts) {
    recovered = await error.attemptRecovery();
    if (!recovered) {
        await new Promise(r => setTimeout(r, 1000)); // 重试间隔 1 秒
    }
}
console.log(recovered ? '服务已恢复' : '服务仍然不可用');
```

## 错误链

保留完整的错误因果链，方便调试：

```js
try {
    await db.query('SELECT ...');
} catch (dbError) {
    const error = new MaxError('查询失败', dbError.message, 500, {
        query: 'SELECT ...',
    });
    error.setCause(dbError);

    const chain = error.getErrorChain();
    // chain = [MaxError('查询失败'), Error('ECONNREFUSED')]

    chain.forEach((err, i) => {
        console.log(`${i === 0 ? '→' : '  └─'} ${err.message}`);
    });
    // → 查询失败
    //   └─ connect ECONNREFUSED 127.0.0.1:3306
}
```

## 错误过滤

按类别、级别或状态码过滤错误：

```js
const error = new MaxError('未找到', 'msg', 404, {}, {
    category: 'database',
    level: 3,
});

error.matchesFilter({ categories: ['database', 'network'] }); // true
error.matchesFilter({ levels: [4] });                          // false
error.matchesFilter({ statusCodes: [404, 500] });              // true
error.matchesFilter({ categories: ['system'], levels: [3] });  // false
```

## 统计与持久化

每次 `new MaxError()` 时自动更新统计：

```js
console.log(MaxError.errorStats);
// {
//   total: 42,
//   byCategory: { system: 10, network: 20, database: 12 },
//   byStatusCode: { '500': 22, '404': 15, '403': 5 },
//   byLevel: { '2': 10, '3': 25, '4': 7 },
//   byTime: {
//     byMinute: { '2025-01-15 08:30': 3, ... },
//     byHour:   { '2025-01-15 08': 15, ... },
//     byDay:    { '2025-01-15': 42 }
//   }
// }

// 手动保存 / 加载
await MaxError.saveStats();
await MaxError.initializeStats(true);

// 重置所有数据
MaxError.resetStats();

// 优雅关闭
process.on('SIGTERM', async () => {
    await MaxError.cleanup();
    process.exit(0);
});
```

持久化配置：

| 选项            | 类型           | 默认值                      | 说明                         |
| --------------- | -------------- | --------------------------- | ---------------------------- |
| `enabled`       | `boolean`      | `true`                      | 启用持久化                   |
| `storageType`   | `string`       | `'file'`                    | `'file'` 或 `'database'`     |
| `filePath`      | `string`       | `'./data/error-stats.json'` | 文件存储路径                 |
| `interval`      | `number`       | `300000`                    | 自动保存间隔（毫秒）         |
| `skipUnchanged` | `boolean`      | `true`                      | 数据未变更时跳过保存         |
| `immediateSave` | `boolean`      | `true`                      | 每次错误后立即保存（带防抖） |
| `dbConnection`  | `object\|null` | `null`                      | MySQL 连接对象               |
| `tableName`     | `string`       | `'error_stats'`             | 数据库表名                   |

## 多通道日志

```js
// 控制台（默认）— 彩色输出
error.handle(null, 'quote', { type: 'iso' });

// 文件 — 自动轮转
error.handle(null, 'quote', { type: 'iso' }, {
    outputType: 'file',
    filePath: './logs/error.log',
    formatJson: true,
});

// 远程 HTTP — 带超时和失败回调
error.handle(null, 'quote', { type: 'iso' }, {
    outputType: 'remote',
});
```

日志轮转配置：

| 选项          | 类型       | 默认值 | 说明                   |
| ------------- | ---------- | ------ | ---------------------- |
| `maxFileSize` | `number`   | `10MB` | 触发轮转的最大文件大小 |
| `backupCount` | `number`   | `5`    | 保留的备份文件数量     |
| `onError`     | `function` | `null` | 自定义错误回调         |

## 配置参考

所有功能均可通过 `js/MaxError.config.js` 或 `MaxError.loadConfig()` 配置。

```js
// 运行时覆盖配置
MaxError.loadConfig({
    rateLimiting: { enabled: true, maxPerWindow: 50 },
    sanitizer: { enabled: true },
    aggregation: { enabled: true },
});
```

顶层配置项：

| 配置项                  | 说明                       |
| ----------------------- | -------------------------- |
| `categories`            | 错误类别枚举定义           |
| `levels`                | 错误级别枚举定义           |
| `defaultCaptureOptions` | 构造函数默认捕获选项       |
| `defaultLogConfig`      | 默认日志输出类型和格式     |
| `networkErrorConfig`    | 网络错误响应格式           |
| `performance`           | 性能指标采集和最大恢复次数 |
| `logRetention`          | 文件轮转设置               |
| `remoteLogging`         | 远程 HTTP 日志端点和超时   |
| `defaultContext`        | 默认上下文字段             |
| `rateLimiting`          | 限流器配置                 |
| `sanitizer`             | 敏感数据脱敏规则           |
| `aggregation`           | 错误聚合设置               |
| `errorCodes`            | 错误码注册表               |
| `middleware`            | Express 中间件设置         |
| `statsPersistence`      | 统计持久化设置             |

## 项目结构

```
max-error/
├── js/
│   ├── MaxError.js           # 核心库（1650 行）
│   ├── MaxError.config.js    # 完整配置（带注释）
│   └── MaxError.test.js      # 135 个单元测试（vitest）
├── examples/
│   ├── 01-basic-usage.js              # 构造函数、上下文、指标
│   ├── 02-error-codes.js             # 错误码注册与使用
│   ├── 03-sanitizer.js               # 脱敏演示
│   ├── 04-rate-limit-and-aggregation.js  # 限流与聚合
│   ├── 05-express-middleware.js       # Express 集成
│   └── 06-recovery-and-chain.js       # 恢复策略与错误链
├── data/
│   └── error-stats.json      # 持久化的错误统计
├── package.json
└── vitest.config.js
```

## 运行示例

```bash
node examples/01-basic-usage.js
node examples/02-error-codes.js
node examples/03-sanitizer.js
node examples/04-rate-limit-and-aggregation.js
node examples/06-recovery-and-chain.js

# Express 示例（需要先安装: pnpm add express）
node examples/05-express-middleware.js
```

## 测试

```bash
pnpm test           # 运行全部 135 个测试
pnpm test:watch     # 监听模式
```

测试覆盖：导出、构造函数、配置验证、统计、时间键、上下文/错误链、指标采集、恢复策略、错误过滤、日期格式化、日志、handle 方法、堆栈解析、持久化、限流、脱敏、聚合、错误码、Express 中间件。

## 与其他库对比

| 特性           | MaxError | [http-errors](https://github.com/jshttp/http-errors) | [boom](https://github.com/hapijs/boom) | [verror](https://github.com/joyent/node-verror) |
| -------------- | -------- | ---------------------------------------------------- | -------------------------------------- | ----------------------------------------------- |
| 错误分类       | ✅        | ❌                                                    | ❌                                      | ❌                                               |
| 错误码         | ✅        | ❌                                                    | ❌                                      | ❌                                               |
| 自动脱敏       | ✅        | ❌                                                    | ❌                                      | ❌                                               |
| 限流           | ✅        | ❌                                                    | ❌                                      | ❌                                               |
| 错误聚合       | ✅        | ❌                                                    | ❌                                      | ❌                                               |
| 统计           | ✅        | ❌                                                    | ❌                                      | ❌                                               |
| Express 中间件 | ✅        | ❌                                                    | ✅                                      | ❌                                               |
| 错误链         | ✅        | ❌                                                    | ❌                                      | ✅                                               |
| 恢复策略       | ✅        | ❌                                                    | ❌                                      | ❌                                               |
| 多通道日志     | ✅        | ❌                                                    | ❌                                      | ❌                                               |
| 上下文追踪     | ✅        | ❌                                                    | ❌                                      | ✅                                               |
| 性能指标       | ✅        | ❌                                                    | ❌                                      | ❌                                               |

## 贡献指南

1. Fork 本仓库
2. 创建特性分支（`git checkout -b feature/amazing-feature`）
3. 为你的改动编写测试
4. 确保所有测试通过（`pnpm test`）
5. 提交改动（`git commit -m 'feat: add amazing feature'`）
6. 推送到分支（`git push origin feature/amazing-feature`）
7. 发起 Pull Request

## 更新日志

### v1.0.0

- 首次发布
- 核心错误处理：类别、级别、状态码
- 错误码体系：`registerErrorCode` / `fromCode`
- 敏感数据脱敏（字段 + 正则模式）
- 滑动窗口限流
- 基于指纹的错误聚合（LRU 淘汰）
- Express 错误处理中间件 + traceId 注入
- 多通道日志（控制台、文件轮转、远程 HTTP）
- 多维度统计与持久化
- 可配置重试的恢复策略
- 错误链：`setCause` / `getErrorChain`
- 135 个单元测试

## 许可证

[MIT](./LICENSE) © MaxKin
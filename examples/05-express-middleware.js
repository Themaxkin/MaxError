/**
 * Express 中间件集成 — 一行代码接入错误处理
 *
 * 运行前需要安装 express:
 *   pnpm add express
 *
 * 运行:
 *   node examples/05-express-middleware.js
 *
 * 测试:
 *   curl http://localhost:3000/api/users/1
 *   curl http://localhost:3000/api/users/999
 *   curl http://localhost:3000/api/pay
 *   curl http://localhost:3000/api/crash
 */
import express from 'express';
import { MaxError, ErrorCategory } from '../js/MaxError.js';

const app = express();
app.use(express.json());

// 注册错误码

MaxError.registerErrorCodes({
    USER_NOT_FOUND: { message: '用户不存在', statusCode: 404, category: 'database', level: 2 },
    PAYMENT_FAILED: { message: '支付处理失败', statusCode: 500, category: 'business', level: 3 },
    INVALID_PARAM: { message: '参数校验失败', statusCode: 400, category: 'validation', level: 1 },
});

// 请求上下文中间件（注入 traceId）

app.use(MaxError.expressRequestContext());

// 业务路由

app.get('/api/users/:id', (req, res) => {
    const { id } = req.params;

    if (id === '999') {
        // 使用错误码抛出
        throw MaxError.fromCode('USER_NOT_FOUND', {
            userId: id,
            traceId: req.traceId,
        });
    }

    res.json({
        success: true,
        data: { id, name: '张三', email: 'zhangsan@example.com' },
        traceId: req.traceId,
    });
});

app.post('/api/pay', (req, res) => {
    // 模拟支付失败
    throw MaxError.fromCode('PAYMENT_FAILED', {
        orderId: 'ORD_12345',
        amount: 99.99,
        traceId: req.traceId,
    });
});

app.get('/api/crash', () => {
    // 模拟未预期的普通 Error（中间件会自动包装为 MaxError）
    throw new Error('Unexpected null pointer');
});

// 错误处理中间件（放在所有路由之后）

app.use(MaxError.expressMiddleware({
    exposeDetails: process.env.NODE_ENV !== 'production',
    onError: null, // 使用默认处理，也可以传自定义函数
}));

// 启动

const PORT = 3000;
app.listen(PORT, () => {
    console.log(`示例服务已启动: http://localhost:${PORT}`);
    console.log();
    console.log('试试这些接口:');
    console.log(`  curl http://localhost:${PORT}/api/users/1       # 正常响应`);
    console.log(`  curl http://localhost:${PORT}/api/users/999     # 用户不存在 (错误码)`);
    console.log(`  curl http://localhost:${PORT}/api/pay -X POST   # 支付失败 (错误码)`);
    console.log(`  curl http://localhost:${PORT}/api/crash         # 未预期异常 (自动包装)`);
});

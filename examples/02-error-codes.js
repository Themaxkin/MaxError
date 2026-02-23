/**
 * 错误码体系 — 统一管理业务错误
 */
import { MaxError } from '../js/MaxError.js';

// 注册错误码

MaxError.registerErrorCodes({
    // 认证相关
    AUTH_001: { message: '用户未登录', statusCode: 401, category: 'authentication', level: 2 },
    AUTH_002: { message: '登录令牌已过期', statusCode: 401, category: 'authentication', level: 2 },
    AUTH_003: { message: '无权访问该资源', statusCode: 403, category: 'authorization', level: 2 },

    // 数据库相关
    DB_001: { message: '数据库连接失败', statusCode: 500, category: 'database', level: 4 },
    DB_002: { message: '数据不存在', statusCode: 404, category: 'database', level: 2 },
    DB_003: { message: '数据写入冲突', statusCode: 409, category: 'database', level: 3 },

    // 业务相关
    BIZ_001: { message: '余额不足', statusCode: 400, category: 'business', level: 2 },
    BIZ_002: { message: '订单已关闭', statusCode: 400, category: 'business', level: 2 },
    BIZ_003: { message: '超出每日限额', statusCode: 429, category: 'business', level: 2 },

    // 参数校验
    VAL_001: { message: '参数格式错误', statusCode: 400, category: 'validation', level: 1 },
    VAL_002: { message: '必填参数缺失', statusCode: 400, category: 'validation', level: 1 },
});

// 使用错误码

// 用户未登录
function checkAuth(token) {
    if (!token) {
        throw MaxError.fromCode('AUTH_001', { endpoint: '/api/orders' });
    }
    if (token === 'expired') {
        throw MaxError.fromCode('AUTH_002', { token: token.slice(0, 8) + '...' });
    }
}

// 余额不足
function processPayment(userId, amount, balance) {
    if (amount > balance) {
        throw MaxError.fromCode('BIZ_001', {
            userId,
            required: amount,
            available: balance,
            deficit: amount - balance,
        });
    }
}

// 参数校验
function validateOrder(order) {
    if (!order.productId) {
        throw MaxError.fromCode('VAL_002', { field: 'productId' });
    }
    if (typeof order.quantity !== 'number' || order.quantity <= 0) {
        throw MaxError.fromCode('VAL_001', {
            field: 'quantity',
            received: order.quantity,
            expected: 'positive number',
        });
    }
}

// 运行演示

console.log('=== 错误码演示 ===\n');

// 查看所有已注册的错误码
const allCodes = MaxError.getAllErrorCodes();
console.log(`已注册 ${allCodes.size} 个错误码:\n`);
for (const [code, def] of allCodes) {
    console.log(`  ${code}: ${def.message} (${def.statusCode})`);
}

console.log('\n--- 触发错误 ---\n');

try {
    checkAuth(null);
} catch (e) {
    e.handle(null, 'quote', { type: 'iso' }, { outputType: 'console' });
    console.log(`错误码: ${e.errorCode}\n`);
}

try {
    processPayment('user_001', 500, 200);
} catch (e) {
    e.handle(null, 'quote', { type: 'iso' }, { outputType: 'console' });
    console.log(`错误码: ${e.errorCode}\n`);
}

try {
    validateOrder({ quantity: -1 });
} catch (e) {
    e.handle(null, 'quote', { type: 'iso' }, { outputType: 'console' });
    console.log(`错误码: ${e.errorCode}\n`);
}

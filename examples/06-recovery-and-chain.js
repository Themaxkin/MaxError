/**
 * 恢复策略与错误链 — 自动重试 + 错误溯源
 */
import { MaxError, ErrorCategory } from '../js/MaxError.js';

console.log('=== 恢复策略演示 ===\n');

// 模拟一个不稳定的外部服务
let callCount = 0;
async function unstableService() {
    callCount++;
    if (callCount < 3) {
        throw new Error(`Service unavailable (attempt ${callCount})`);
    }
    return { status: 'ok', data: 'success' };
}

// 场景: 调用外部服务失败，注册恢复策略自动重试
async function callExternalAPI() {
    try {
        return await unstableService();
    } catch (originalError) {
        const error = new MaxError(
            '外部服务调用失败',
            originalError.message,
            503,
            { service: 'payment-gateway', endpoint: '/api/charge' },
            { category: ErrorCategory.NETWORK, level: 3 }
        );

        // 设置错误链 — 保留原始错误
        error.setCause(originalError);

        // 注册恢复策略 — 最多重试 3 次
        error.registerRecovery(async () => {
            console.log(`  重试中... (第 ${error.recovery.attempts + 1} 次)`);
            const result = await unstableService();
            console.log('  重试成功:', result);
        }, 3);

        return error;
    }
}

// 执行
const result = await callExternalAPI();

if (result instanceof MaxError) {
    console.log('初始调用失败:', result.customMessage);
    console.log();

    // 查看错误链
    console.log('--- 错误链 ---');
    const chain = result.getErrorChain();
    chain.forEach((err, i) => {
        const prefix = i === 0 ? '当前错误' : `原因 #${i}`;
        console.log(`  ${prefix}: ${err.message}`);
    });
    console.log();

    // 尝试恢复
    console.log('--- 自动恢复 ---');
    let recovered = false;
    while (!recovered) {
        recovered = await result.attemptRecovery();
        if (!recovered && result.recovery.attempts >= result.recovery.maxAttempts) {
            console.log('  所有重试均失败，放弃恢复');
            break;
        }
    }

    if (recovered) {
        console.log('\n服务已恢复正常!');
    }
}

// 错误过滤演示

console.log('\n=== 错误过滤演示 ===\n');

const errors = [
    new MaxError('系统错误', 'sys', 500, {}, { category: 'system', level: 3 }),
    new MaxError('网络错误', 'net', 502, {}, { category: 'network', level: 2 }),
    new MaxError('验证错误', 'val', 400, {}, { category: 'validation', level: 1 }),
    new MaxError('数据库错误', 'db', 500, {}, { category: 'database', level: 4 }),
    new MaxError('认证错误', 'auth', 401, {}, { category: 'authentication', level: 2 }),
];

// 只看严重错误 (level >= 3)
const critical = errors.filter(e => e.matchesFilter({ levels: [3, 4] }));
console.log('严重错误 (level >= 3):');
critical.forEach(e => console.log(`  - ${e.customMessage} [${e.category}] level=${e.level}`));

// 只看 500 状态码
const serverErrors = errors.filter(e => e.matchesFilter({ statusCodes: [500] }));
console.log('\n服务器错误 (500):');
serverErrors.forEach(e => console.log(`  - ${e.customMessage} [${e.category}]`));

// 组合过滤
const networkOrAuth = errors.filter(e =>
    e.matchesFilter({ categories: ['network', 'authentication'] })
);
console.log('\n网络/认证错误:');
networkOrAuth.forEach(e => console.log(`  - ${e.customMessage} [${e.category}]`));

// 查看统计
console.log('\n--- 当前统计 ---');
console.log(`  总错误数: ${MaxError.errorStats.total}`);
console.log('  按类别:', MaxError.errorStats.byCategory);
console.log('  按状态码:', MaxError.errorStats.byStatusCode);

/**
 * 限流与聚合 — 高并发场景下避免日志风暴
 */
import { MaxError, ErrorCategory } from '../js/MaxError.js';

// 配置限流: 每 5 秒内同一错误最多记录 3 次
MaxError.loadConfig({
    rateLimiting: {
        enabled: true,
        windowMs: 5000,
        maxPerWindow: 3,
        onRateLimited: (fingerprint, count) => {
            console.log(`  [限流] 指纹 "${fingerprint}" 已达上限 (${count} 次)，后续错误将被静默`);
        },
    },
    aggregation: {
        enabled: true,
        windowMs: 10000,
        maxFingerprints: 500,
        onAggregated: (fingerprint, count) => {
            if (count % 5 === 0) {
                console.log(`  [聚合] 指纹 "${fingerprint}" 已累计 ${count} 次`);
            }
        },
    },
});

console.log('=== 限流与聚合演示 ===\n');

// 模拟高并发场景: 同一个数据库连接错误短时间内触发 10 次
console.log('--- 模拟数据库连接错误 x10 ---\n');

for (let i = 1; i <= 10; i++) {
    const err = new MaxError(
        '数据库连接超时',
        'Connection timeout after 5000ms',
        500,
        { host: 'db-master.internal', port: 3306, attempt: i },
        { category: ErrorCategory.DATABASE, level: 3 }
    );

    const status = err.rateLimited ? '已限流' : '已记录';
    console.log(`  第 ${i} 次: ${status} | 聚合计数: ${err.aggregationCount} | 首次: ${err.isFirstOccurrence}`);

    // handle 会自动跳过被限流的错误
    err.handle(null, 'quote', { type: 'iso' }, { outputType: 'console' });
}

console.log('\n--- 不同类型的错误不会互相影响 ---\n');

// 重置限流窗口
MaxError.resetRateLimiting();

const err1 = new MaxError('错误A', 'Type A error', 500, {}, { category: 'system', level: 3 });
const err2 = new MaxError('错误B', 'Type B error', 404, {}, { category: 'network', level: 2 });

console.log(`  错误A 指纹: ${err1.fingerprint}`);
console.log(`  错误B 指纹: ${err2.fingerprint}`);
console.log(`  两者指纹相同: ${err1.fingerprint === err2.fingerprint}`);

// 查看聚合统计
console.log('\n--- 聚合统计 ---\n');
const allAgg = MaxError.getAggregation();
for (const [fp, data] of allAgg) {
    console.log(`  ${fp}: ${data.count} 次 (首次: ${new Date(data.firstTime).toISOString()})`);
}

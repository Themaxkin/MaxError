/**
 * 基础用法 — 创建和处理错误
 */
import { MaxError, ErrorCategory, ErrorLevel } from '../js/MaxError.js';

// 模拟一个业务函数
async function getUserById(id) {
    if (!id) {
        throw new MaxError(
            '用户ID不能为空',
            'Missing required parameter: id',
            400,
            { parameter: 'id', function: 'getUserById' },
            {
                category: ErrorCategory.VALIDATION,
                level: ErrorLevel.WARNING,
            }
        );
    }

    // 模拟数据库查询失败
    throw new MaxError(
        '用户查询失败',
        `User not found: ${id}`,
        404,
        { userId: id, function: 'getUserById' },
        {
            category: ErrorCategory.DATABASE,
            level: ErrorLevel.ERROR,
            // 开启所有采集
            captureTimestamp: true,
            captureEnvironment: true,
            captureContext: true,
            captureStackTrace: true,
            captureMetrics: true,
            initialContext: { userId: id, sessionId: 'sess_abc123' },
        }
    );
}

// 使用
const startTime = Date.now();
try {
    await getUserById('user_999');
} catch (error) {
    if (error instanceof MaxError) {
        const endTime = Date.now();

        // 收集性能指标
        error.collectMetrics('getUserById', startTime, endTime);

        // 添加额外上下文
        error.addContext('retryCount', 0);
        error.addContext('requestId', 'req_xyz789');

        // 处理错误（输出到控制台）
        error.handle(null, 'quote', { type: 'iso' }, { outputType: 'console' });

        console.log('\n--- 错误详情 ---');
        console.log('指纹:', error.fingerprint);
        console.log('类别:', error.category);
        console.log('级别:', error.level);
        console.log('是否首次出现:', error.isFirstOccurrence);
        console.log('聚合次数:', error.aggregationCount);
    }
}

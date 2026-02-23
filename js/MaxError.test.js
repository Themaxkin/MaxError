import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MaxError, ErrorCategory, ErrorLevel } from './MaxError.js';

// 每个测试前重置状态
beforeEach(() => {
    MaxError.resetStats();
    MaxError.statsChanged = false;
    MaxError.lastSavedStatsHash = null;
    MaxError.pendingSave = false;
    if (MaxError.debounceTimer) {
        clearTimeout(MaxError.debounceTimer);
        MaxError.debounceTimer = null;
    }
    MaxError.stopStatsPersistence();
    // 禁用持久化避免测试中的文件 IO
    MaxError.config.statsPersistence = {
        ...MaxError.config.statsPersistence,
        enabled: false,
        refreshOnInit: false,
        refreshOnIncrement: false,
        immediateSave: false,
    };
});

afterEach(() => {
    vi.restoreAllMocks();
});

// 导出

describe('exports', () => {
    it('should export ErrorCategory from config', () => {
        expect(ErrorCategory).toBeDefined();
        expect(ErrorCategory.SYSTEM).toBe('system');
        expect(ErrorCategory.NETWORK).toBe('network');
    });

    it('should export ErrorLevel from config', () => {
        expect(ErrorLevel).toBeDefined();
        expect(typeof ErrorLevel.DEBUG).toBe('number');
        expect(typeof ErrorLevel.ERROR).toBe('number');
        expect(ErrorLevel.DEBUG).toBeLessThan(ErrorLevel.ERROR);
    });
});

// 构造函数

describe('constructor', () => {
    it('should create a basic MaxError instance', () => {
        const err = new MaxError('自定义消息', 'original msg', 500, { key: 'val' });
        expect(err).toBeInstanceOf(Error);
        expect(err).toBeInstanceOf(MaxError);
        expect(err.name).toBe('MaxError');
        expect(err.customMessage).toBe('自定义消息');
        expect(err.originalMessage).toBe('original msg');
        expect(err.message).toBe('original msg');
        expect(err.statusCode).toBe(500);
        expect(err.details).toEqual({ key: 'val' });
    });

    it('should use default category and level when not specified', () => {
        const err = new MaxError(null, 'test', 400);
        expect(err.category).toBeDefined();
        expect(typeof err.level).toBe('number');
    });

    it('should accept custom category and level via options', () => {
        const err = new MaxError('msg', 'orig', 403, {}, {
            category: ErrorCategory.NETWORK,
            level: ErrorLevel.CRITICAL || 4,
        });
        expect(err.category).toBe('network');
    });

    it('should capture timestamp when captureTimestamp is true', () => {
        const before = Date.now();
        const err = new MaxError('msg', 'orig', 500, {}, { captureTimestamp: true });
        const after = Date.now();
        expect(err.timestamp).toBeGreaterThanOrEqual(before);
        expect(err.timestamp).toBeLessThanOrEqual(after);
    });

    it('should capture environment when captureEnvironment is true', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { captureEnvironment: true });
        expect(err.environment).toBeDefined();
        expect(typeof err.environment).toBe('string');
    });

    it('should capture context with initialContext when captureContext is true', () => {
        const err = new MaxError('msg', 'orig', 500, {}, {
            captureContext: true,
            initialContext: { userId: 'u1', sessionId: 's1' },
        });
        expect(err.context).toBeDefined();
        expect(err.context.userId).toBe('u1');
        expect(err.context.sessionId).toBe('s1');
        expect(err.context.timestamp).toBeDefined();
    });

    it('should capture stack trace when captureStackTrace is true', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { captureStackTrace: true });
        // fileName 应该指向测试文件而非 MaxError.js
        if (err.fileName) {
            expect(err.fileName).not.toContain('MaxError.js');
        }
    });

    it('should initialize metrics as null when captureMetrics is true and metricsCollection is enabled', () => {
        const origMetrics = MaxError.config.performance.metricsCollection;
        MaxError.config.performance.metricsCollection = true;
        const err = new MaxError('msg', 'orig', 500, {}, { captureMetrics: true });
        expect(err.metrics).toBeNull();
        MaxError.config.performance.metricsCollection = origMetrics;
    });

    it('should default details to empty object when not provided', () => {
        const err = new MaxError('msg', 'orig', 500);
        expect(err.details).toEqual({});
    });
});

// 配置

describe('config', () => {
    it('loadConfig should merge new config', () => {
        const original = { ...MaxError.config };
        MaxError.loadConfig({ defaultContext: { userId: 'test-user' } });
        expect(MaxError.config.defaultContext.userId).toBe('test-user');
        // 恢复
        MaxError.config = original;
    });

    it('validateAndInitConfig should fill missing categories', () => {
        const origCats = MaxError.config.categories;
        MaxError.config.categories = null;
        MaxError.validateAndInitConfig();
        expect(MaxError.config.categories).toBeDefined();
        expect(MaxError.config.categories.SYSTEM).toBe('system');
        MaxError.config.categories = origCats;
    });

    it('validateAndInitConfig should fill missing levels', () => {
        const origLevels = MaxError.config.levels;
        MaxError.config.levels = {};
        MaxError.validateAndInitConfig();
        expect(MaxError.config.levels.ERROR).toBe(3);
        MaxError.config.levels = origLevels;
    });

    it('validateAndInitConfig should fill missing defaultCaptureOptions', () => {
        const orig = MaxError.config.defaultCaptureOptions;
        MaxError.config.defaultCaptureOptions = null;
        MaxError.validateAndInitConfig();
        expect(MaxError.config.defaultCaptureOptions).toBeDefined();
        expect(MaxError.config.defaultCaptureOptions.captureStackTrace).toBe(false);
        MaxError.config.defaultCaptureOptions = orig;
    });

    it('validateAndInitConfig should fill missing performance', () => {
        const orig = MaxError.config.performance;
        MaxError.config.performance = null;
        MaxError.validateAndInitConfig();
        expect(MaxError.config.performance.maxRecoveryAttempts).toBe(3);
        MaxError.config.performance = orig;
    });

    it('validateAndInitConfig should fill missing networkErrorConfig', () => {
        const orig = MaxError.config.networkErrorConfig;
        MaxError.config.networkErrorConfig = null;
        MaxError.validateAndInitConfig();
        expect(MaxError.config.networkErrorConfig.includeStackTrace).toBe(false);
        MaxError.config.networkErrorConfig = orig;
    });

    it('validateAndInitConfig should fill missing defaultLogConfig', () => {
        const orig = MaxError.config.defaultLogConfig;
        MaxError.config.defaultLogConfig = null;
        MaxError.validateAndInitConfig();
        expect(MaxError.config.defaultLogConfig.outputType).toBe('console');
        MaxError.config.defaultLogConfig = orig;
    });
});


// 统计

describe('stats', () => {
    it('should increment stats on error creation', () => {
        expect(MaxError.errorStats.total).toBe(0);
        new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(MaxError.errorStats.total).toBe(1);
        expect(MaxError.errorStats.byCategory['system']).toBe(1);
        expect(MaxError.errorStats.byStatusCode[500]).toBe(1);
        expect(MaxError.errorStats.byLevel[3]).toBe(1);
    });

    it('should accumulate stats across multiple errors', () => {
        new MaxError('a', 'a', 500, {}, { category: 'system', level: 3 });
        new MaxError('b', 'b', 404, {}, { category: 'network', level: 2 });
        new MaxError('c', 'c', 500, {}, { category: 'system', level: 3 });
        expect(MaxError.errorStats.total).toBe(3);
        expect(MaxError.errorStats.byCategory['system']).toBe(2);
        expect(MaxError.errorStats.byCategory['network']).toBe(1);
        expect(MaxError.errorStats.byStatusCode[500]).toBe(2);
        expect(MaxError.errorStats.byStatusCode[404]).toBe(1);
    });

    it('should track time-based stats', () => {
        new MaxError('msg', 'orig', 500, {}, { captureTimestamp: true, category: 'system', level: 3 });
        const byDay = MaxError.errorStats.byTime.byDay;
        const byHour = MaxError.errorStats.byTime.byHour;
        const byMinute = MaxError.errorStats.byTime.byMinute;
        expect(Object.keys(byDay).length).toBeGreaterThan(0);
        expect(Object.keys(byHour).length).toBeGreaterThan(0);
        expect(Object.keys(byMinute).length).toBeGreaterThan(0);
    });

    it('resetStats should clear all stats', () => {
        new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(MaxError.errorStats.total).toBe(1);
        MaxError.resetStats();
        expect(MaxError.errorStats.total).toBe(0);
        expect(MaxError.errorStats.byCategory).toEqual({});
        expect(MaxError.errorStats.byStatusCode).toEqual({});
        expect(MaxError.errorStats.byLevel).toEqual({});
    });

    it('statsChanged should be true after creating an error', () => {
        MaxError.statsChanged = false;
        new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(MaxError.statsChanged).toBe(true);
    });

    it('generateStatsHash should return a JSON string', () => {
        new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        const hash = MaxError.generateStatsHash();
        expect(typeof hash).toBe('string');
        const parsed = JSON.parse(hash);
        expect(parsed.total).toBe(1);
    });

    it('hasStatsChanged should detect changes', () => {
        MaxError.lastSavedStatsHash = null;
        // 第一次调用应该返回 true（lastSavedStatsHash 为 null）
        expect(MaxError.hasStatsChanged()).toBe(true);
        // 没有变化时应该返回 false
        expect(MaxError.hasStatsChanged()).toBe(false);
        // 创建新错误后应该返回 true
        new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(MaxError.hasStatsChanged()).toBe(true);
    });
});

// getTimeKey

describe('getTimeKey', () => {
    it('should format minute key correctly', () => {
        // 2026-01-15 10:30:00 UTC
        const ts = new Date(2026, 0, 15, 10, 30, 0).getTime();
        const key = MaxError.getTimeKey(ts, 'minute');
        expect(key).toMatch(/^2026-01-15 10:30$/);
    });

    it('should format hour key correctly', () => {
        const ts = new Date(2026, 0, 15, 10, 30, 0).getTime();
        const key = MaxError.getTimeKey(ts, 'hour');
        expect(key).toMatch(/^2026-01-15 10$/);
    });

    it('should format day key correctly', () => {
        const ts = new Date(2026, 0, 15, 10, 30, 0).getTime();
        const key = MaxError.getTimeKey(ts, 'day');
        expect(key).toBe('2026-01-15');
    });

    it('should default to day format for unknown period', () => {
        const ts = new Date(2026, 0, 15).getTime();
        const key = MaxError.getTimeKey(ts, 'unknown');
        expect(key).toBe('2026-01-15');
    });
});

// 上下文 & 错误链

describe('context and error chain', () => {
    it('addContext should add key-value to context', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { captureContext: true });
        err.addContext('requestId', 'req-123');
        expect(err.context.requestId).toBe('req-123');
    });

    it('addContext should be chainable', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { captureContext: true });
        const result = err.addContext('a', 1).addContext('b', 2);
        expect(result).toBe(err);
        expect(err.context.a).toBe(1);
        expect(err.context.b).toBe(2);
    });

    it('addContext should do nothing if context is not captured', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { captureContext: false });
        err.addContext('key', 'val');
        expect(err.context).toBeUndefined();
    });

    it('getContext should return context value', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { captureContext: true });
        err.addContext('userId', 'u1');
        expect(err.getContext('userId')).toBe('u1');
    });

    it('getContext should return undefined for missing key', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { captureContext: true });
        expect(err.getContext('nonexistent')).toBeUndefined();
    });

    it('getContext should return undefined when context not captured', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { captureContext: false });
        expect(err.getContext('key')).toBeUndefined();
    });

    it('setCause should set error cause', () => {
        const err = new MaxError('msg', 'orig', 500);
        const cause = new Error('root cause');
        err.setCause(cause);
        expect(err.cause).toBe(cause);
    });

    it('setCause should be chainable', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.setCause(new Error('cause'));
        expect(result).toBe(err);
    });

    it('getErrorChain should return chain of errors', () => {
        const root = new Error('root');
        const mid = new MaxError('mid', 'mid', 500);
        mid.setCause(root);
        const top = new MaxError('top', 'top', 500);
        top.setCause(mid);

        const chain = top.getErrorChain();
        expect(chain).toHaveLength(3);
        expect(chain[0]).toBe(top);
        expect(chain[1]).toBe(mid);
        expect(chain[2]).toBe(root);
    });

    it('getErrorChain should return single item when no cause', () => {
        const err = new MaxError('msg', 'orig', 500);
        const chain = err.getErrorChain();
        expect(chain).toHaveLength(1);
        expect(chain[0]).toBe(err);
    });
});


// 性能指标

describe('collectMetrics', () => {
    it('should collect metrics when metrics is initialized', () => {
        const origMetrics = MaxError.config.performance.metricsCollection;
        MaxError.config.performance.metricsCollection = true;
        const err = new MaxError('msg', 'orig', 500, {}, { captureMetrics: true });
        expect(err.metrics).toBeNull();

        const start = 1000;
        const end = 2500;
        err.collectMetrics('testOp', start, end);
        expect(err.metrics.operation).toBe('testOp');
        expect(err.metrics.duration).toBe(1500);
        expect(err.metrics.timestamp).toBeDefined();
        MaxError.config.performance.metricsCollection = origMetrics;
    });

    it('should be chainable', () => {
        const origMetrics = MaxError.config.performance.metricsCollection;
        MaxError.config.performance.metricsCollection = true;
        const err = new MaxError('msg', 'orig', 500, {}, { captureMetrics: true });
        const result = err.collectMetrics('op', 0, 100);
        expect(result).toBe(err);
        MaxError.config.performance.metricsCollection = origMetrics;
    });

    it('should not set metrics when metrics is not initialized', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { captureMetrics: false });
        err.collectMetrics('op', 0, 100);
        expect(err.metrics).toBeUndefined();
    });
});

// 恢复策略

describe('recovery', () => {
    it('registerRecovery should set recovery strategy', () => {
        const err = new MaxError('msg', 'orig', 500);
        const fn = vi.fn();
        err.registerRecovery(fn, 3);
        expect(err.recovery).toBeDefined();
        expect(err.recovery.fn).toBe(fn);
        expect(err.recovery.maxAttempts).toBe(3);
        expect(err.recovery.attempts).toBe(0);
    });

    it('registerRecovery should be chainable', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.registerRecovery(() => { }, 2);
        expect(result).toBe(err);
    });

    it('attemptRecovery should call recovery fn and return true on success', async () => {
        const err = new MaxError('msg', 'orig', 500);
        const fn = vi.fn().mockResolvedValue(undefined);
        err.registerRecovery(fn, 3);

        const result = await err.attemptRecovery();
        expect(result).toBe(true);
        expect(fn).toHaveBeenCalledTimes(1);
        expect(err.recovery.attempts).toBe(1);
    });

    it('attemptRecovery should return false when recovery fn throws', async () => {
        const err = new MaxError('msg', 'orig', 500);
        const fn = vi.fn().mockRejectedValue(new Error('fail'));
        err.registerRecovery(fn, 3);

        vi.spyOn(console, 'error').mockImplementation(() => { });
        const result = await err.attemptRecovery();
        expect(result).toBe(false);
        expect(err.recovery.attempts).toBe(1);
    });

    it('attemptRecovery should return false when max attempts reached', async () => {
        const err = new MaxError('msg', 'orig', 500);
        const fn = vi.fn().mockRejectedValue(new Error('fail'));
        err.registerRecovery(fn, 1);

        vi.spyOn(console, 'error').mockImplementation(() => { });
        await err.attemptRecovery(); // attempt 1 - fails
        const result = await err.attemptRecovery(); // attempt 2 - exceeds max
        expect(result).toBe(false);
        expect(fn).toHaveBeenCalledTimes(1); // 只调用了一次因为第二次超过 maxAttempts
    });

    it('attemptRecovery should return false when no recovery registered', async () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = await err.attemptRecovery();
        expect(result).toBe(false);
    });
});

// 过滤器

describe('matchesFilter', () => {
    it('should return true when no filter provided', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err.matchesFilter()).toBe(true);
        expect(err.matchesFilter(null)).toBe(true);
    });

    it('should filter by categories', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err.matchesFilter({ categories: ['system'] })).toBe(true);
        expect(err.matchesFilter({ categories: ['network'] })).toBe(false);
        expect(err.matchesFilter({ categories: ['system', 'network'] })).toBe(true);
    });

    it('should filter by levels', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err.matchesFilter({ levels: [3] })).toBe(true);
        expect(err.matchesFilter({ levels: [1, 2] })).toBe(false);
    });

    it('should filter by statusCodes', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err.matchesFilter({ statusCodes: [500] })).toBe(true);
        expect(err.matchesFilter({ statusCodes: [404, 403] })).toBe(false);
    });

    it('should combine multiple filters (AND logic)', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err.matchesFilter({ categories: ['system'], levels: [3], statusCodes: [500] })).toBe(true);
        expect(err.matchesFilter({ categories: ['system'], levels: [1] })).toBe(false);
    });

    it('should ignore empty filter arrays', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err.matchesFilter({ categories: [], levels: [], statusCodes: [] })).toBe(true);
    });
});

// getDate

describe('getDate', () => {
    it('should return locale string when type is not "quote"', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.getDate('other');
        expect(typeof result).toBe('string');
    });

    it('should call function when eventTime is a function', () => {
        const err = new MaxError('msg', 'orig', 500);
        const fn = () => '2026-01-01';
        expect(err.getDate('quote', fn)).toBe('2026-01-01');
    });

    it('should return string when eventTime is a string', () => {
        const err = new MaxError('msg', 'orig', 500);
        expect(err.getDate('quote', 'custom-time')).toBe('custom-time');
    });

    it('should use customFunction from eventTime object', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.getDate('quote', { customFunction: () => 'custom-result' });
        expect(result).toBe('custom-result');
    });

    it('should return timestamp when eventType is "timestamp"', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.getDate('quote', { type: 'timestamp' });
        expect(typeof result).toBe('number');
    });

    it('should return ISO string when eventType is "iso"', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.getDate('quote', { type: 'iso' });
        expect(typeof result).toBe('string');
        expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('should return locale date string when eventType is "localeDateString"', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.getDate('quote', { type: 'localeDateString' });
        expect(typeof result).toBe('string');
    });

    it('should return locale time string when eventType is "localeTimeString"', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.getDate('quote', { type: 'localeTimeString' });
        expect(typeof result).toBe('string');
    });

    it('should default to datetime format', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.getDate('quote', { type: 'datetime' });
        expect(typeof result).toBe('string');
    });

    it('should return locale string when eventTime is undefined in quote mode', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.getDate('quote');
        expect(typeof result).toBe('string');
    });
});


// 日志输出

describe('logging', () => {
    it('logToConsole should log with color formatting', async () => {
        const logSpy = vi.spyOn(console, 'log').mockImplementation(() => { });
        const err = new MaxError('msg', 'orig', 500);
        const errorData = { message: 'test', statusCode: 500 };

        await err.logToConsole('2026-01-01', errorData, false);
        expect(logSpy).toHaveBeenCalledWith(
            '\x1b[41m\x1b[37m%s\x1b[0m',
            ' 2026-01-01|MaxError ',
            errorData
        );
    });

    it('logToConsole should output JSON when formatJson is true', async () => {
        const logSpy = vi.spyOn(console, 'log').mockImplementation(() => { });
        const err = new MaxError('msg', 'orig', 500);
        const errorData = { message: 'test' };

        await err.logToConsole('2026-01-01', errorData, true);
        expect(logSpy).toHaveBeenCalledTimes(2);
        // 第二次调用应该是 JSON 字符串
        expect(logSpy.mock.calls[1][0]).toBe(JSON.stringify(errorData, null, 2));
    });

    it('errorLog should route to console by default', async () => {
        const err = new MaxError('msg', 'orig', 500);
        const spy = vi.spyOn(err, 'logToConsole').mockImplementation(() => { });
        await err.errorLog('time', { msg: 'test' }, { outputType: 'console' });
        expect(spy).toHaveBeenCalled();
    });

    it('errorLog should route to file when outputType is file', async () => {
        const err = new MaxError('msg', 'orig', 500);
        const spy = vi.spyOn(err, 'logToFile').mockImplementation(() => { });
        await err.errorLog('time', { msg: 'test' }, { outputType: 'file', filePath: '/tmp/test.log' });
        expect(spy).toHaveBeenCalled();
    });

    it('errorLog should route to remote when outputType is remote', async () => {
        const err = new MaxError('msg', 'orig', 500);
        const spy = vi.spyOn(err, 'logToRemote').mockImplementation(() => { });
        await err.errorLog('time', { msg: 'test' }, { outputType: 'remote' });
        expect(spy).toHaveBeenCalled();
    });

    it('errorLog should default to console for unknown outputType', async () => {
        const err = new MaxError('msg', 'orig', 500);
        const spy = vi.spyOn(err, 'logToConsole').mockImplementation(() => { });
        await err.errorLog('time', { msg: 'test' }, { outputType: 'unknown' });
        expect(spy).toHaveBeenCalled();
    });
});

// handle

describe('handle', () => {
    it('should call errorLog with correct data', () => {
        const err = new MaxError('自定义消息', 'original', 500, { fn: 'test' }, {
            category: 'system',
            level: 3,
        });
        const logSpy = vi.spyOn(err, 'errorLog').mockImplementation(() => { });

        err.handle(null, 'quote', { customFunction: () => '2026-01-01' });

        expect(logSpy).toHaveBeenCalledTimes(1);
        const [errorTime, errorData] = logSpy.mock.calls[0];
        expect(errorTime).toBe('2026-01-01');
        expect(errorData.message).toBe('自定义消息');
        expect(errorData.originalMessage).toBe('original');
        expect(errorData.statusCode).toBe(500);
        expect(errorData.category).toBe('system');
    });

    it('should include optional fields when captured', () => {
        const origMetrics = MaxError.config.performance.metricsCollection;
        MaxError.config.performance.metricsCollection = true;
        const err = new MaxError('msg', 'orig', 500, {}, {
            captureTimestamp: true,
            captureEnvironment: true,
            captureContext: true,
            captureStackTrace: true,
            captureMetrics: true,
            category: 'system',
            level: 3,
        });
        err.collectMetrics('op', 0, 100);
        const logSpy = vi.spyOn(err, 'errorLog').mockImplementation(() => { });

        err.handle(null, 'quote', '2026-01-01');

        const errorData = logSpy.mock.calls[0][1];
        expect(errorData.timestamp).toBeDefined();
        expect(errorData.environment).toBeDefined();
        expect(errorData.context).toBeDefined();
        expect(errorData.metrics).toBeDefined();
        MaxError.config.performance.metricsCollection = origMetrics;
    });

    it('should send HTTP response for network errors with res object', () => {
        const err = new MaxError('msg', 'orig', 500, {}, {
            category: ErrorCategory.NETWORK,
            level: 3,
        });
        vi.spyOn(err, 'errorLog').mockImplementation(() => { });

        const jsonFn = vi.fn();
        const statusFn = vi.fn().mockReturnValue({ json: jsonFn });
        const mockRes = { status: statusFn };

        err.handle(mockRes, 'quote', '2026-01-01');

        expect(statusFn).toHaveBeenCalledWith(500);
        expect(jsonFn).toHaveBeenCalledTimes(1);
        const responseBody = jsonFn.mock.calls[0][0];
        expect(responseBody.type).toBe('network');
    });

    it('should not send HTTP response for non-network errors', () => {
        const err = new MaxError('msg', 'orig', 500, {}, {
            category: 'system',
            level: 3,
        });
        vi.spyOn(err, 'errorLog').mockImplementation(() => { });

        const statusFn = vi.fn();
        const mockRes = { status: statusFn };

        err.handle(mockRes, 'quote', '2026-01-01');
        expect(statusFn).not.toHaveBeenCalled();
    });

    it('should not send HTTP response when res is null', () => {
        const err = new MaxError('msg', 'orig', 500, {}, {
            category: ErrorCategory.NETWORK,
            level: 3,
        });
        vi.spyOn(err, 'errorLog').mockImplementation(() => { });
        // 不应该抛错
        expect(() => err.handle(null, 'quote', '2026-01-01')).not.toThrow();
    });
});

// parseStack

describe('parseStack', () => {
    it('should return null values for empty stack', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.parseStack(null);
        expect(result).toEqual({ fileName: null, lineNumber: null, columnNumber: null });
    });

    it('should return null values for undefined stack', () => {
        const err = new MaxError('msg', 'orig', 500);
        const result = err.parseStack(undefined);
        expect(result).toEqual({ fileName: null, lineNumber: null, columnNumber: null });
    });

    it('should parse a valid stack trace', () => {
        const err = new MaxError('msg', 'orig', 500);
        const stack = `Error: test
    at Object.<anonymous> (/path/to/test.js:10:15)
    at Module._compile (internal/modules/cjs/loader.js:999:30)`;
        const result = err.parseStack(stack);
        expect(result.fileName).toBe('/path/to/test.js');
        expect(result.lineNumber).toBe(10);
        expect(result.columnNumber).toBe(15);
    });

    it('should skip MaxError.js frames', () => {
        const err = new MaxError('msg', 'orig', 500);
        const stack = `Error: test
    at new MaxError (/path/to/MaxError.js:100:10)
    at Object.<anonymous> (/path/to/caller.js:20:5)`;
        const result = err.parseStack(stack);
        expect(result.fileName).toBe('/path/to/caller.js');
        expect(result.lineNumber).toBe(20);
    });
});

// 持久化相关

describe('persistence', () => {
    it('startStatsPersistence and stopStatsPersistence should manage timer', () => {
        MaxError.config.statsPersistence = {
            ...MaxError.config.statsPersistence,
            enabled: true,
            interval: 60000,
            skipUnchanged: true,
        };
        MaxError.startStatsPersistence();
        expect(MaxError.statsPersistenceTimer).not.toBeNull();

        MaxError.stopStatsPersistence();
        expect(MaxError.statsPersistenceTimer).toBeNull();
    });

    it('cleanup should stop timers and clear debounce', async () => {
        MaxError.statsChanged = false;
        MaxError.lastSavedStatsHash = null;
        MaxError.debounceTimer = setTimeout(() => { }, 99999);

        await MaxError.cleanup();

        expect(MaxError.statsPersistenceTimer).toBeNull();
        // debounceTimer 应该被清理了（不会再触发）
    });

    it('forceSaveStats should not save when stats unchanged', async () => {
        MaxError.statsChanged = false;
        const spy = vi.spyOn(MaxError, 'saveStatsToStorage').mockResolvedValue();
        await MaxError.forceSaveStats();
        expect(spy).not.toHaveBeenCalled();
    });
});


// 限流 (Rate Limiting)

describe('rate limiting', () => {
    beforeEach(() => {
        MaxError.resetRateLimiting();
        MaxError.config.rateLimiting = {
            enabled: true,
            windowMs: 1000,
            maxPerWindow: 3,
            onRateLimited: null,
        };
    });

    it('should allow errors under the limit', () => {
        const fp = 'test|500|msg';
        expect(MaxError.isRateLimited(fp)).toBe(false);
        expect(MaxError.isRateLimited(fp)).toBe(false);
        expect(MaxError.isRateLimited(fp)).toBe(false);
    });

    it('should rate limit after exceeding maxPerWindow', () => {
        const fp = 'test|500|msg';
        MaxError.isRateLimited(fp); // 1
        MaxError.isRateLimited(fp); // 2
        MaxError.isRateLimited(fp); // 3
        expect(MaxError.isRateLimited(fp)).toBe(true); // 4th - limited
    });

    it('should track different fingerprints independently', () => {
        MaxError.isRateLimited('fp1');
        MaxError.isRateLimited('fp1');
        MaxError.isRateLimited('fp1');
        expect(MaxError.isRateLimited('fp1')).toBe(true);
        expect(MaxError.isRateLimited('fp2')).toBe(false); // different fingerprint
    });

    it('should call onRateLimited callback when limited', () => {
        const callback = vi.fn();
        MaxError.config.rateLimiting.onRateLimited = callback;
        const fp = 'test|500|msg';
        MaxError.isRateLimited(fp);
        MaxError.isRateLimited(fp);
        MaxError.isRateLimited(fp);
        MaxError.isRateLimited(fp); // triggers limit
        expect(callback).toHaveBeenCalledWith(fp, 3);
    });

    it('should not rate limit when disabled', () => {
        MaxError.config.rateLimiting.enabled = false;
        const fp = 'test|500|msg';
        for (let i = 0; i < 10; i++) {
            expect(MaxError.isRateLimited(fp)).toBe(false);
        }
    });

    it('should expire old entries after window passes', async () => {
        MaxError.config.rateLimiting.windowMs = 50; // 50ms window
        const fp = 'test|500|msg';
        MaxError.isRateLimited(fp);
        MaxError.isRateLimited(fp);
        MaxError.isRateLimited(fp);
        expect(MaxError.isRateLimited(fp)).toBe(true);

        // Wait for window to expire
        await new Promise(resolve => setTimeout(resolve, 60));
        expect(MaxError.isRateLimited(fp)).toBe(false);
    });

    it('resetRateLimiting should clear all windows', () => {
        const fp = 'test|500|msg';
        MaxError.isRateLimited(fp);
        MaxError.isRateLimited(fp);
        MaxError.isRateLimited(fp);
        MaxError.resetRateLimiting();
        expect(MaxError.isRateLimited(fp)).toBe(false);
    });

    it('should set rateLimited flag on error instance', () => {
        MaxError.config.rateLimiting.maxPerWindow = 1;
        const err1 = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err1.rateLimited).toBe(false);
        // Same fingerprint, should be limited
        const err2 = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err2.rateLimited).toBe(true);
    });

    it('handle should skip logging when rate limited', () => {
        MaxError.config.rateLimiting.maxPerWindow = 1;
        const err1 = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        const err2 = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        const logSpy = vi.spyOn(err2, 'errorLog').mockImplementation(() => { });
        err2.handle(null, 'quote', '2026-01-01');
        expect(logSpy).not.toHaveBeenCalled();
    });
});

// 脱敏 (Sanitizer)

describe('sanitizer', () => {
    beforeEach(() => {
        MaxError.config.sanitizer = {
            enabled: true,
            fields: ['password', 'token', 'secret', 'authorization', 'creditCard'],
            patterns: [
                { regex: /\b\d{15,19}\b/g, replacement: '***CARD***' },
                { regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, replacement: '***EMAIL***' },
                { regex: /\b1[3-9]\d{9}\b/g, replacement: '***PHONE***' },
            ],
            replacement: '******',
            customSanitizer: null,
        };
    });

    it('should sanitize sensitive fields in objects', () => {
        const data = { username: 'john', password: 'secret123', token: 'abc-xyz' };
        const result = MaxError.sanitize(data);
        expect(result.username).toBe('john');
        expect(result.password).toBe('******');
        expect(result.token).toBe('******');
    });

    it('should sanitize fields case-insensitively', () => {
        const data = { Password: 'secret', TOKEN: 'abc' };
        const result = MaxError.sanitize(data);
        expect(result.Password).toBe('******');
        expect(result.TOKEN).toBe('******');
    });

    it('should sanitize nested objects', () => {
        const data = {
            user: { name: 'john', password: 'secret' },
            meta: { token: 'abc' },
        };
        const result = MaxError.sanitize(data);
        expect(result.user.password).toBe('******');
        expect(result.meta.token).toBe('******');
        expect(result.user.name).toBe('john');
    });

    it('should sanitize arrays', () => {
        const data = [
            { password: 'a' },
            { password: 'b', name: 'john' },
        ];
        const result = MaxError.sanitize(data);
        expect(result[0].password).toBe('******');
        expect(result[1].password).toBe('******');
        expect(result[1].name).toBe('john');
    });

    it('should apply regex patterns to strings', () => {
        const data = { info: 'Contact user@example.com or call 13812345678' };
        const result = MaxError.sanitize(data);
        expect(result.info).toContain('***EMAIL***');
        expect(result.info).toContain('***PHONE***');
    });

    it('should sanitize card numbers in strings', () => {
        const data = { note: 'Card number is 6222021234567890123' };
        const result = MaxError.sanitize(data);
        expect(result.note).toContain('***CARD***');
        expect(result.note).not.toContain('6222021234567890123');
    });

    it('should handle circular references', () => {
        const data = { name: 'test' };
        data.self = data;
        const result = MaxError.sanitize(data);
        expect(result.self).toBe('[Circular]');
        expect(result.name).toBe('test');
    });

    it('should return data as-is when disabled', () => {
        MaxError.config.sanitizer.enabled = false;
        const data = { password: 'secret' };
        const result = MaxError.sanitize(data);
        expect(result.password).toBe('secret');
    });

    it('should use customSanitizer when provided', () => {
        MaxError.config.sanitizer.customSanitizer = (data) => ({ ...data, sanitized: true });
        const data = { password: 'secret' };
        const result = MaxError.sanitize(data);
        expect(result.sanitized).toBe(true);
        expect(result.password).toBe('secret'); // custom sanitizer doesn't remove it
    });

    it('should handle null and undefined values', () => {
        expect(MaxError.sanitize(null)).toBeNull();
        expect(MaxError.sanitize(undefined)).toBeUndefined();
    });

    it('should sanitize error details on construction', () => {
        const err = new MaxError('msg', 'orig', 500, {
            password: 'secret123',
            username: 'john',
        }, { category: 'system', level: 3 });
        expect(err.details.password).toBe('******');
        expect(err.details.username).toBe('john');
    });
});


// 错误聚合 (Aggregation)

describe('aggregation', () => {
    beforeEach(() => {
        MaxError.resetAggregation();
        MaxError.config.aggregation = {
            enabled: true,
            windowMs: 60000,
            maxFingerprints: 100,
            onAggregated: null,
        };
    });

    it('should return isFirst=true for first occurrence', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err.isFirstOccurrence).toBe(true);
        expect(err.aggregationCount).toBe(1);
    });

    it('should aggregate same fingerprint errors', () => {
        const err1 = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        const err2 = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err1.isFirstOccurrence).toBe(true);
        expect(err2.isFirstOccurrence).toBe(false);
        expect(err2.aggregationCount).toBe(2);
    });

    it('should not aggregate different fingerprints', () => {
        const err1 = new MaxError('msg1', 'orig1', 500, {}, { category: 'system', level: 3 });
        const err2 = new MaxError('msg2', 'orig2', 404, {}, { category: 'network', level: 2 });
        expect(err1.isFirstOccurrence).toBe(true);
        expect(err2.isFirstOccurrence).toBe(true);
    });

    it('should call onAggregated callback on repeated errors', () => {
        const callback = vi.fn();
        MaxError.config.aggregation.onAggregated = callback;
        new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(callback).toHaveBeenCalledTimes(1);
        expect(callback.mock.calls[0][1]).toBe(2); // count
    });

    it('getAggregation should return specific fingerprint data', () => {
        const err = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        const agg = MaxError.getAggregation(err.fingerprint);
        expect(agg).not.toBeNull();
        expect(agg.count).toBe(1);
        expect(agg.firstError).toBe(err);
    });

    it('getAggregation should return null for unknown fingerprint', () => {
        expect(MaxError.getAggregation('nonexistent')).toBeNull();
    });

    it('getAggregation without args should return all', () => {
        new MaxError('msg1', 'orig1', 500, {}, { category: 'system', level: 3 });
        new MaxError('msg2', 'orig2', 404, {}, { category: 'network', level: 2 });
        const all = MaxError.getAggregation();
        expect(all.size).toBe(2);
    });

    it('should evict oldest fingerprint when maxFingerprints reached', () => {
        MaxError.config.aggregation.maxFingerprints = 2;
        new MaxError('msg1', 'orig1', 500, {}, { category: 'system', level: 3 });
        new MaxError('msg2', 'orig2', 404, {}, { category: 'network', level: 2 });
        new MaxError('msg3', 'orig3', 403, {}, { category: 'validation', level: 1 });
        const all = MaxError.getAggregation();
        expect(all.size).toBe(2);
    });

    it('should not aggregate when disabled', () => {
        MaxError.config.aggregation.enabled = false;
        const err1 = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        const err2 = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err1.aggregationCount).toBe(1);
        expect(err2.aggregationCount).toBe(1);
        expect(err1.isFirstOccurrence).toBe(true);
        expect(err2.isFirstOccurrence).toBe(true);
    });

    it('resetAggregation should clear all data', () => {
        new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        MaxError.resetAggregation();
        const all = MaxError.getAggregation();
        expect(all.size).toBe(0);
    });
});

// 错误码体系 (Error Code)

describe('error codes', () => {
    beforeEach(() => {
        MaxError._errorCodeRegistry.clear();
        MaxError.config.errorCodes = {
            enabled: true,
            prefix: 'ERR',
            separator: '_',
            registry: {},
        };
    });

    it('registerErrorCode should register a code', () => {
        MaxError.registerErrorCode('AUTH_001', {
            message: '用户未认证',
            statusCode: 401,
            category: 'authentication',
            level: 2,
        });
        const def = MaxError.getErrorCodeDefinition('AUTH_001');
        expect(def).not.toBeNull();
        expect(def.message).toBe('用户未认证');
        expect(def.statusCode).toBe(401);
    });

    it('registerErrorCodes should batch register', () => {
        MaxError.registerErrorCodes({
            'AUTH_001': { message: '用户未认证', statusCode: 401 },
            'DB_001': { message: '数据库连接失败', statusCode: 500 },
        });
        expect(MaxError.getErrorCodeDefinition('AUTH_001')).not.toBeNull();
        expect(MaxError.getErrorCodeDefinition('DB_001')).not.toBeNull();
    });

    it('fromCode should create MaxError from registered code', () => {
        MaxError.registerErrorCode('AUTH_001', {
            message: '用户未认证',
            statusCode: 401,
            category: 'authentication',
            level: 2,
        });
        const err = MaxError.fromCode('AUTH_001', { userId: '123' });
        expect(err).toBeInstanceOf(MaxError);
        expect(err.errorCode).toBe('AUTH_001');
        expect(err.customMessage).toBe('用户未认证');
        expect(err.statusCode).toBe(401);
        expect(err.category).toBe('authentication');
        expect(err.details.userId).toBe('123');
    });

    it('fromCode should handle unknown code gracefully', () => {
        const err = MaxError.fromCode('UNKNOWN_999');
        expect(err).toBeInstanceOf(MaxError);
        expect(err.errorCode).toBe('UNKNOWN_999');
        expect(err.statusCode).toBe(500);
        expect(err.customMessage).toContain('Unknown error code');
    });

    it('fromCode should allow options to override definition', () => {
        MaxError.registerErrorCode('AUTH_001', {
            message: '用户未认证',
            statusCode: 401,
            category: 'authentication',
            level: 2,
        });
        const err = MaxError.fromCode('AUTH_001', {}, { level: 4 });
        expect(err.level).toBe(4);
    });

    it('should also look up codes from config registry', () => {
        MaxError.config.errorCodes.registry = {
            'CFG_001': { message: '配置错误', statusCode: 500, category: 'system', level: 4 },
        };
        const err = MaxError.fromCode('CFG_001');
        expect(err.errorCode).toBe('CFG_001');
        expect(err.customMessage).toBe('配置错误');
    });

    it('runtime registry should take priority over config registry', () => {
        MaxError.config.errorCodes.registry = {
            'AUTH_001': { message: '配置版本', statusCode: 401 },
        };
        MaxError.registerErrorCode('AUTH_001', {
            message: '运行时版本',
            statusCode: 403,
        });
        const def = MaxError.getErrorCodeDefinition('AUTH_001');
        expect(def.message).toBe('运行时版本');
        expect(def.statusCode).toBe(403);
    });

    it('getAllErrorCodes should merge runtime and config registries', () => {
        MaxError.registerErrorCode('AUTH_001', { message: 'runtime' });
        MaxError.config.errorCodes.registry = {
            'DB_001': { message: 'config' },
        };
        const all = MaxError.getAllErrorCodes();
        expect(all.has('AUTH_001')).toBe(true);
        expect(all.has('DB_001')).toBe(true);
    });

    it('loadConfig should auto-register error codes from config', () => {
        MaxError.loadConfig({
            errorCodes: {
                registry: {
                    'SYS_001': { message: '系统错误', statusCode: 500 },
                },
            },
        });
        expect(MaxError._errorCodeRegistry.has('SYS_001')).toBe(true);
    });
});

// Express 中间件

describe('express middleware', () => {
    function createMockReq(overrides = {}) {
        return {
            path: '/api/test',
            method: 'GET',
            ip: '127.0.0.1',
            get: vi.fn().mockReturnValue('test-agent'),
            headers: {},
            ...overrides,
        };
    }

    function createMockRes() {
        const res = {
            headersSent: false,
            status: vi.fn(),
            json: vi.fn(),
            setHeader: vi.fn(),
        };
        res.status.mockReturnValue(res);
        return res;
    }

    beforeEach(() => {
        MaxError.config.middleware = {
            captureUnhandled: true,
            defaultCategory: 'system',
            defaultLevel: 3,
            exposeDetails: false,
            onError: null,
        };
    });

    it('expressMiddleware should return a function with 4 params', () => {
        const mw = MaxError.expressMiddleware();
        expect(typeof mw).toBe('function');
        expect(mw.length).toBe(4);
    });

    it('should wrap plain Error into MaxError and respond', () => {
        const mw = MaxError.expressMiddleware();
        const req = createMockReq();
        const res = createMockRes();
        const next = vi.fn();
        const err = new Error('Something broke');

        mw(err, req, res, next);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledTimes(1);
        const body = res.json.mock.calls[0][0];
        expect(body.success).toBe(false);
        expect(body.error.message).toBe('Something broke');
    });

    it('should pass through MaxError instances', () => {
        const mw = MaxError.expressMiddleware();
        const req = createMockReq();
        const res = createMockRes();
        const next = vi.fn();
        const err = new MaxError('自定义', 'original', 403, { key: 'val' }, {
            category: 'authentication',
            level: 2,
        });

        mw(err, req, res, next);

        expect(res.status).toHaveBeenCalledWith(403);
        const body = res.json.mock.calls[0][0];
        expect(body.error.category).toBe('authentication');
    });

    it('should not expose details when exposeDetails is false', () => {
        const mw = MaxError.expressMiddleware();
        const req = createMockReq();
        const res = createMockRes();
        const err = new Error('test');

        mw(err, req, res, vi.fn());

        const body = res.json.mock.calls[0][0];
        expect(body.error.details).toBeUndefined();
        expect(body.error.stack).toBeUndefined();
    });

    it('should expose details when exposeDetails is true', () => {
        const mw = MaxError.expressMiddleware({ exposeDetails: true });
        const req = createMockReq();
        const res = createMockRes();
        const err = new Error('test');

        mw(err, req, res, vi.fn());

        const body = res.json.mock.calls[0][0];
        expect(body.error.details).toBeDefined();
        expect(body.error.stack).toBeDefined();
    });

    it('should call custom onError callback when provided', () => {
        const onError = vi.fn();
        const mw = MaxError.expressMiddleware({ onError });
        const req = createMockReq();
        const res = createMockRes();
        const err = new Error('test');

        mw(err, req, res, vi.fn());

        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError.mock.calls[0][0]).toBeInstanceOf(MaxError);
        expect(res.status).not.toHaveBeenCalled(); // custom handler takes over
    });

    it('should not send response if headers already sent', () => {
        const mw = MaxError.expressMiddleware();
        const req = createMockReq();
        const res = createMockRes();
        res.headersSent = true;
        const err = new Error('test');

        mw(err, req, res, vi.fn());

        expect(res.status).not.toHaveBeenCalled();
    });

    it('should preserve statusCode from original error', () => {
        const mw = MaxError.expressMiddleware();
        const req = createMockReq();
        const res = createMockRes();
        const err = new Error('Not Found');
        err.statusCode = 404;

        mw(err, req, res, vi.fn());

        expect(res.status).toHaveBeenCalledWith(404);
    });

    it('should include errorCode in response when present', () => {
        MaxError.registerErrorCode('AUTH_001', {
            message: '未认证',
            statusCode: 401,
            category: 'authentication',
        });
        const mw = MaxError.expressMiddleware();
        const req = createMockReq();
        const res = createMockRes();
        const err = MaxError.fromCode('AUTH_001');

        mw(err, req, res, vi.fn());

        const body = res.json.mock.calls[0][0];
        expect(body.error.code).toBe('AUTH_001');
    });

    it('expressRequestContext should set traceId', () => {
        const mw = MaxError.expressRequestContext();
        const req = createMockReq();
        const res = createMockRes();
        const next = vi.fn();

        mw(req, res, next);

        expect(req.traceId).toBeDefined();
        expect(typeof req.traceId).toBe('string');
        expect(res.setHeader).toHaveBeenCalledWith('X-Trace-Id', req.traceId);
        expect(next).toHaveBeenCalled();
    });

    it('expressRequestContext should inherit x-trace-id header', () => {
        const mw = MaxError.expressRequestContext();
        const req = createMockReq({ headers: { 'x-trace-id': 'inherited-id' } });
        const res = createMockRes();
        const next = vi.fn();

        mw(req, res, next);

        expect(req.traceId).toBe('inherited-id');
    });
});

// generateFingerprint

describe('generateFingerprint', () => {
    it('should generate consistent fingerprint for same error', () => {
        const err1 = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        const err2 = new MaxError('msg', 'orig', 500, {}, { category: 'system', level: 3 });
        expect(err1.fingerprint).toBe(err2.fingerprint);
    });

    it('should generate different fingerprints for different errors', () => {
        const err1 = new MaxError('msg1', 'orig1', 500, {}, { category: 'system', level: 3 });
        const err2 = new MaxError('msg2', 'orig2', 404, {}, { category: 'network', level: 2 });
        expect(err1.fingerprint).not.toBe(err2.fingerprint);
    });

    it('should include errorCode in fingerprint when present', () => {
        MaxError.registerErrorCode('TEST_001', { message: 'test', statusCode: 500 });
        const err = MaxError.fromCode('TEST_001');
        expect(err.fingerprint).toContain('TEST_001');
    });
});

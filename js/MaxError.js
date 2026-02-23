// MaxError.js
import { MaxErrorConfig as ImportedConfig } from './MaxError.config.js';

const MaxErrorConfig = ImportedConfig || {
    categories: {
        SYSTEM: 'system',
        NETWORK: 'network',
        VALIDATION: 'validation',
        DATABASE: 'database',
        AUTHENTICATION: 'authentication',
        AUTHORIZATION: 'authorization'
    },
    levels: {
        DEBUG: 0,
        INFO: 1,
        WARN: 2,
        ERROR: 3,
        FATAL: 4
    },
    defaultCaptureOptions: {
        captureStackTrace: false,
        captureTimestamp: false,
        captureEnvironment: false,
        captureContext: false,
        captureMetrics: false
    },
    performance: {
        metricsCollection: false,
        maxRecoveryAttempts: 3
    },
    networkErrorConfig: {
        includeStackTrace: false,
        responseFormat: {}
    },
    defaultLogConfig: {
        outputType: 'console',
        formatJson: false
    },
    defaultContext: {}
};
/**
 * @enum {string} ErrorCategory - 错误类别枚举
 */
export const ErrorCategory = MaxErrorConfig.categories;

/**
 * @enum {number} ErrorLevel - 错误级别枚举
 */
export const ErrorLevel = MaxErrorConfig.levels;

/**
 * @class MaxError - 错误处理
 * @description 错误处理类，用于处理错误并记录错误信息
 * @extends Error
 */
export class MaxError extends Error {
    // 标志位追踪统计信息是否发生变化
    static statsChanged = false;
    static lastSavedStatsHash = null;
    // 批量保存统计信息相关属性
    static pendingSave = false;
    static debounceTimer = null;
    // 错误统计属性
    static errorStats = {
        total: 0,
        byCategory: {},
        byStatusCode: {},
        byLevel: {},
        byTime: {
            byMinute: {},  // 按分钟统计
            byHour: {},    // 按小时统计
            byDay: {}      // 按天统计
        }
    };
    // 静态配置属性
    static config = MaxErrorConfig;

    // 限流相关
    // 滑动窗口限流记录: Map<fingerprint, Array<timestamp>>
    static _rateLimitWindows = new Map();

    // 聚合相关
    // 错误聚合记录: Map<fingerprint, { count, firstError, firstTime, lastTime }>
    static _aggregationMap = new Map();

    // 错误码注册表
    static _errorCodeRegistry = new Map();

    /**
     * 验证并初始化配置
     */
    static validateAndInitConfig() {
        // 确保类别存在
        if (!this.config.categories || Object.keys(this.config.categories).length === 0) {
            this.config.categories = {
                SYSTEM: 'system',
                NETWORK: 'network',
                VALIDATION: 'validation',
                DATABASE: 'database',
                AUTHENTICATION: 'authentication',
                AUTHORIZATION: 'authorization'
            };
        }
        // 确保级别存在
        if (!this.config.levels || Object.keys(this.config.levels).length === 0) {
            this.config.levels = {
                DEBUG: 0,
                INFO: 1,
                WARN: 2,
                ERROR: 3,
                FATAL: 4
            };
        }
        // 确保其他必要配置存在
        if (!this.config.defaultCaptureOptions) {
            this.config.defaultCaptureOptions = {
                captureStackTrace: false,
                captureTimestamp: false,
                captureEnvironment: false,
                captureContext: false,
                captureMetrics: false
            };
        }
        if (!this.config.performance) {
            this.config.performance = {
                metricsCollection: false,
                maxRecoveryAttempts: 3
            };
        }
        // 确保 networkErrorConfig 存在
        if (!this.config.networkErrorConfig) {
            this.config.networkErrorConfig = {
                includeStackTrace: false,
                responseFormat: {}
            };
        }
        // 确保 defaultLogConfig 存在
        if (!this.config.defaultLogConfig) {
            this.config.defaultLogConfig = {
                outputType: 'console',
                formatJson: false
            };
        }
    }
    // 统计持久化定时器
    static statsPersistenceTimer = null;

    // 限流

    /**
     * 生成错误指纹，用于限流和聚合
     * @param {MaxError} error - 错误实例
     * @returns {string} 错误指纹
     */
    static generateFingerprint(error) {
        const parts = [
            error.category || 'unknown',
            String(error.statusCode || 0),
            error.originalMessage || '',
        ];
        if (error.errorCode) {
            parts.unshift(error.errorCode);
        }
        return parts.join('|');
    }

    /**
     * 检查错误是否被限流
     * @param {string} fingerprint - 错误指纹
     * @returns {boolean} true 表示被限流（应该丢弃），false 表示放行
     */
    static isRateLimited(fingerprint) {
        const cfg = MaxError.config.rateLimiting;
        if (!cfg || !cfg.enabled) return false;

        const now = Date.now();
        const windowMs = cfg.windowMs || 60000;
        const maxPerWindow = cfg.maxPerWindow || 100;

        if (!MaxError._rateLimitWindows.has(fingerprint)) {
            MaxError._rateLimitWindows.set(fingerprint, []);
        }

        const timestamps = MaxError._rateLimitWindows.get(fingerprint);
        // 清除过期的时间戳
        const cutoff = now - windowMs;
        while (timestamps.length > 0 && timestamps[0] <= cutoff) {
            timestamps.shift();
        }

        if (timestamps.length >= maxPerWindow) {
            // 触发限流回调
            if (typeof cfg.onRateLimited === 'function') {
                cfg.onRateLimited(fingerprint, timestamps.length);
            }
            return true;
        }

        timestamps.push(now);
        return false;
    }

    /**
     * 清除限流窗口数据
     */
    static resetRateLimiting() {
        MaxError._rateLimitWindows.clear();
    }

    // 脱敏

    /**
     * 对数据进行深度脱敏
     * @param {*} data - 需要脱敏的数据
     * @param {Set} [seen] - 循环引用检测
     * @returns {*} 脱敏后的数据
     */
    static sanitize(data, seen = new Set()) {
        const cfg = MaxError.config.sanitizer;
        if (!cfg || !cfg.enabled) return data;

        // 自定义脱敏函数优先
        if (typeof cfg.customSanitizer === 'function') {
            return cfg.customSanitizer(data);
        }

        return MaxError._sanitizeValue(data, cfg, seen);
    }

    /**
     * 递归脱敏值
     * @private
     */
    static _sanitizeValue(value, cfg, seen) {
        if (value === null || value === undefined) return value;

        // 处理字符串 — 应用正则脱敏
        if (typeof value === 'string') {
            return MaxError._sanitizeString(value, cfg);
        }

        // 处理数组
        if (Array.isArray(value)) {
            return value.map(item => MaxError._sanitizeValue(item, cfg, seen));
        }

        // 处理对象
        if (typeof value === 'object') {
            // 循环引用检测
            if (seen.has(value)) return '[Circular]';
            seen.add(value);

            const result = {};
            const fieldsLower = (cfg.fields || []).map(f => f.toLowerCase());
            const replacement = cfg.replacement || '******';

            for (const key of Object.keys(value)) {
                if (fieldsLower.includes(key.toLowerCase())) {
                    result[key] = replacement;
                } else {
                    result[key] = MaxError._sanitizeValue(value[key], cfg, seen);
                }
            }
            seen.delete(value);
            return result;
        }

        return value;
    }

    /**
     * 对字符串应用正则脱敏
     * @private
     */
    static _sanitizeString(str, cfg) {
        if (!cfg.patterns || !Array.isArray(cfg.patterns)) return str;
        let result = str;
        for (const pattern of cfg.patterns) {
            if (pattern.regex) {
                // 重置 lastIndex 以防全局正则状态残留
                if (pattern.regex.global) pattern.regex.lastIndex = 0;
                result = result.replace(pattern.regex, pattern.replacement || '******');
            }
        }
        return result;
    }

    // 错误聚合

    /**
     * 记录错误到聚合窗口，返回聚合信息
     * @param {MaxError} error - 错误实例
     * @param {string} fingerprint - 错误指纹
     * @returns {{ count: number, isFirst: boolean }} 聚合结果
     */
    static aggregate(error, fingerprint) {
        const cfg = MaxError.config.aggregation;
        if (!cfg || !cfg.enabled) return { count: 1, isFirst: true };

        const now = Date.now();
        const windowMs = cfg.windowMs || 60000;

        // 清理过期的聚合记录
        MaxError._cleanupAggregation(now, windowMs);

        // 限制最大指纹数
        const maxFingerprints = cfg.maxFingerprints || 1000;
        if (!MaxError._aggregationMap.has(fingerprint) && MaxError._aggregationMap.size >= maxFingerprints) {
            // 淘汰最旧的记录
            let oldestKey = null;
            let oldestTime = Infinity;
            for (const [key, val] of MaxError._aggregationMap) {
                if (val.firstTime < oldestTime) {
                    oldestTime = val.firstTime;
                    oldestKey = key;
                }
            }
            if (oldestKey) MaxError._aggregationMap.delete(oldestKey);
        }

        if (MaxError._aggregationMap.has(fingerprint)) {
            const record = MaxError._aggregationMap.get(fingerprint);
            record.count++;
            record.lastTime = now;

            // 触发聚合回调
            if (typeof cfg.onAggregated === 'function') {
                cfg.onAggregated(fingerprint, record.count, record.firstError);
            }

            return { count: record.count, isFirst: false };
        }

        MaxError._aggregationMap.set(fingerprint, {
            count: 1,
            firstError: error,
            firstTime: now,
            lastTime: now,
        });

        return { count: 1, isFirst: true };
    }

    /**
     * 获取聚合统计信息
     * @param {string} [fingerprint] - 可选，指定指纹；不传则返回全部
     * @returns {object|Map} 聚合信息
     */
    static getAggregation(fingerprint) {
        if (fingerprint) {
            return MaxError._aggregationMap.get(fingerprint) || null;
        }
        return new Map(MaxError._aggregationMap);
    }

    /**
     * 清理过期的聚合记录
     * @private
     */
    static _cleanupAggregation(now, windowMs) {
        const cutoff = now - windowMs;
        for (const [key, val] of MaxError._aggregationMap) {
            if (val.lastTime < cutoff) {
                MaxError._aggregationMap.delete(key);
            }
        }
    }

    /**
     * 清除聚合数据
     */
    static resetAggregation() {
        MaxError._aggregationMap.clear();
    }

    // 错误码体系

    /**
     * 注册错误码
     * @param {string} code - 错误码，如 'AUTH_001'
     * @param {object} definition - 错误码定义
     * @param {string} definition.message - 错误消息
     * @param {number} [definition.statusCode=500] - HTTP 状态码
     * @param {string} [definition.category='system'] - 错误类别
     * @param {number} [definition.level=3] - 错误级别
     */
    static registerErrorCode(code, definition) {
        MaxError._errorCodeRegistry.set(code, {
            message: definition.message || code,
            statusCode: definition.statusCode || 500,
            category: definition.category || 'system',
            level: definition.level ?? 3,
            ...definition,
        });
    }

    /**
     * 批量注册错误码
     * @param {object} registry - { code: definition } 映射
     */
    static registerErrorCodes(registry) {
        for (const [code, definition] of Object.entries(registry)) {
            MaxError.registerErrorCode(code, definition);
        }
    }

    /**
     * 通过错误码创建 MaxError 实例
     * @param {string} code - 错误码
     * @param {object} [details={}] - 错误详情
     * @param {object} [options={}] - 额外选项（会覆盖错误码定义）
     * @returns {MaxError} 错误实例
     */
    static fromCode(code, details = {}, options = {}) {
        // 先查实例注册表，再查配置注册表
        const definition = MaxError._errorCodeRegistry.get(code)
            || (MaxError.config.errorCodes?.registry?.[code]);

        if (!definition) {
            const err = new MaxError(
                `Unknown error code: ${code}`,
                `Error code '${code}' is not registered`,
                500,
                details,
                options
            );
            err.errorCode = code;
            err.fingerprint = MaxError.generateFingerprint(err);
            return err;
        }

        const err = new MaxError(
            definition.message,
            definition.message,
            definition.statusCode || 500,
            details,
            {
                category: definition.category || 'system',
                level: definition.level ?? 3,
                ...options,
            }
        );
        err.errorCode = code;
        // 重新生成包含 errorCode 的指纹
        err.fingerprint = MaxError.generateFingerprint(err);
        return err;
    }

    /**
     * 获取已注册的错误码定义
     * @param {string} code - 错误码
     * @returns {object|null} 错误码定义
     */
    static getErrorCodeDefinition(code) {
        return MaxError._errorCodeRegistry.get(code)
            || (MaxError.config.errorCodes?.registry?.[code])
            || null;
    }

    /**
     * 获取所有已注册的错误码
     * @returns {Map} 错误码注册表
     */
    static getAllErrorCodes() {
        const merged = new Map(MaxError._errorCodeRegistry);
        const configRegistry = MaxError.config.errorCodes?.registry;
        if (configRegistry) {
            for (const [code, def] of Object.entries(configRegistry)) {
                if (!merged.has(code)) {
                    merged.set(code, def);
                }
            }
        }
        return merged;
    }

    // Express/Koa 中间件

    /**
     * Express 错误处理中间件
     * @param {object} [middlewareOptions={}] - 中间件选项（覆盖配置）
     * @returns {function} Express 错误处理中间件 (err, req, res, next)
     */
    static expressMiddleware(middlewareOptions = {}) {
        return (err, req, res, next) => {
            const cfg = { ...MaxError.config.middleware, ...middlewareOptions };

            // 如果已经是 MaxError 实例，直接处理
            let maxError;
            if (err instanceof MaxError) {
                maxError = err;
            } else {
                // 包装为 MaxError
                maxError = new MaxError(
                    err.message || 'Internal Server Error',
                    err.message || 'Internal Server Error',
                    err.statusCode || err.status || 500,
                    {
                        originalError: err.toString(),
                        stack: err.stack,
                        path: req.path,
                        method: req.method,
                    },
                    {
                        category: cfg.defaultCategory || 'system',
                        level: cfg.defaultLevel ?? 3,
                    }
                );
                maxError.setCause(err);
            }

            // 添加请求上下文
            if (maxError.context) {
                maxError.addContext('path', req.path);
                maxError.addContext('method', req.method);
                maxError.addContext('ip', req.ip);
                maxError.addContext('userAgent', req.get('user-agent'));
            }

            // 自定义错误处理回调
            if (typeof cfg.onError === 'function') {
                cfg.onError(maxError, req, res);
                return;
            }

            // 默认处理：记录日志 + 返回响应
            maxError.handle(null, 'quote', { type: 'iso' });

            // 如果响应还没发送
            if (!res.headersSent) {
                const statusCode = maxError.statusCode || 500;
                const responseBody = {
                    success: false,
                    error: {
                        message: maxError.customMessage || 'Internal Server Error',
                        code: maxError.errorCode || undefined,
                        category: maxError.category,
                    },
                };

                // 生产环境不暴露详情
                if (cfg.exposeDetails) {
                    responseBody.error.details = maxError.details;
                    responseBody.error.stack = maxError.stack;
                }

                res.status(statusCode).json(responseBody);
            }
        };
    }

    /**
     * Express 请求上下文中间件（在路由之前使用，自动注入 traceId 等）
     * @returns {function} Express 中间件 (req, res, next)
     */
    static expressRequestContext() {
        return (req, res, next) => {
            // 生成或继承 traceId
            req.traceId = req.headers['x-trace-id']
                || req.headers['x-request-id']
                || MaxError._generateId();
            res.setHeader('X-Trace-Id', req.traceId);
            next();
        };
    }

    /**
     * 生成简单的唯一 ID
     * @private
     */
    static _generateId() {
        const timestamp = Date.now().toString(36);
        const random = Math.random().toString(36).substring(2, 10);
        return `${timestamp}-${random}`;
    }

    /**
     * 加载配置
     * @param {Object} newConfig - 新的配置对象
     */
    static loadConfig(newConfig) {
        this.config = { ...this.config, ...newConfig };
        // 如果启用了统计持久化，启动定时保存
        if (this.config.statsPersistence && this.config.statsPersistence.enabled) {
            this.startStatsPersistence();
        }
        // 加载配置中的错误码注册表
        if (this.config.errorCodes?.registry) {
            this.registerErrorCodes(this.config.errorCodes.registry);
        }
    }
    /**
     * 初始化统计信息
     * @param {boolean} forceRefresh - 是否强制从存储刷新数据
     */
    static async initializeStats(forceRefresh = false) {
        if (forceRefresh || (this.config.statsPersistence && this.config.statsPersistence.enabled)) {
            const persistedStats = await this.loadStatsFromStorage();
            if (persistedStats) {
                this.errorStats = {
                    ...this.errorStats,
                    ...persistedStats,
                    byTime: {
                        byMinute: { ...(this.errorStats.byTime.byMinute || {}), ...(persistedStats.byTime?.byMinute || {}) },
                        byHour: { ...(this.errorStats.byTime.byHour || {}), ...(persistedStats.byTime?.byHour || {}) },
                        byDay: { ...(this.errorStats.byTime.byDay || {}), ...(persistedStats.byTime?.byDay || {}) }
                    }
                };
            }
        }
    }
    /**
     * 带防抖的保存方法，避免过于频繁的保存操作
     */
    static async saveStatsWithDebounce(delay = 1000) {
        // 清除之前的延迟保存定时器
        if (MaxError.debounceTimer) {
            clearTimeout(MaxError.debounceTimer);
        }
        // 设置新的延迟保存
        MaxError.debounceTimer = setTimeout(async () => {
            const minThreshold = MaxError.config.statsPersistence.minChangeThreshold || 1;
            if (MaxError.errorStats.total % minThreshold === 0) {
                if (MaxError.statsChanged && MaxError.hasStatsChanged()) {
                    await MaxError.saveStatsToStorage();
                    MaxError.statsChanged = false;
                }
            } else {
                console.debug(`Stats changed but not reaching threshold (${minThreshold}), skipping save operation`);
            }
        }, delay);
    }
    /**
     * 强制立即保存（不带防抖）
     */
    static async forceSaveStats() {
        if (MaxError.statsChanged && MaxError.hasStatsChanged()) {
            await this.saveStatsToStorage();
            MaxError.statsChanged = false;
        }
    }
    /**
     * 启动统计信息持久化定时任务
     */
    static startStatsPersistence() {
        if (this.statsPersistenceTimer) {
            clearInterval(this.statsPersistenceTimer);
        }
        const interval = this.config.statsPersistence.interval || 300000;
        this.statsPersistenceTimer = setInterval(async () => {
            if (MaxError.config.statsPersistence.skipUnchanged !== false) {
                if (MaxError.statsChanged && MaxError.hasStatsChanged()) {
                    await this.saveStatsToStorage();
                    MaxError.statsChanged = false;
                } else {
                    console.debug('Stats unchanged, skipping save operation');
                }
            } else {
                // 如果未启用跳过未变更数据，则始终保存
                await this.saveStatsToStorage();
                MaxError.statsChanged = false;
            }
        }, interval);
    }
    /**
     * 停止统计信息持久化定时任务
     */
    static stopStatsPersistence() {
        if (this.statsPersistenceTimer) {
            clearInterval(this.statsPersistenceTimer);
            this.statsPersistenceTimer = null;
        }
    }
    /**
     * 手动保存统计信息
     */
    static async saveStats() {
        // 检查是否启用跳过未变更数据的选项
        if (MaxError.config.statsPersistence.skipUnchanged !== false) {
            if (MaxError.statsChanged && MaxError.hasStatsChanged()) {
                await this.saveStatsToStorage();
                MaxError.statsChanged = false;
            }
        } else {
            // 如果未启用跳过未变更数据，则始终保存
            await this.saveStatsToStorage();
            MaxError.statsChanged = false;
        }
    }
    /**
     * 从存储中加载统计信息
     * @private
     */
    static async loadStatsFromStorage() {
        try {
            const storageType = MaxError.config.statsPersistence.storageType || 'file';

            let result;
            switch (storageType) {
                case 'file':
                    result = await this.loadStatsFromFile();
                    break;
                case 'database':
                    result = await this.loadStatsFromDatabase();
                    break;
                default:
                    console.warn(`Unknown storage type: ${storageType}, using file as default`);
                    result = await this.loadStatsFromFile();
                    break;
            }
            // 加载后标记为未变更
            if (result) {
                MaxError.statsChanged = false;
                MaxError.lastSavedStatsHash = MaxError.generateStatsHash();
            }
            return result;
        } catch (error) {
            console.error('Failed to load stats from storage:', error);
            return null;
        }
    }
    /**
     * 保存统计信息到存储
     * @private
     */
    static async saveStatsToStorage() {
        try {
            const storageType = MaxError.config.statsPersistence.storageType || 'file';

            switch (storageType) {
                case 'file':
                    await this.saveStatsToFile();
                    break;
                case 'database':
                    await this.saveStatsToDatabase();
                    break;
                default:
                    console.warn(`Unknown storage type: ${storageType}, using file as default`);
                    await this.saveStatsToFile();
                    break;
            }
        } catch (error) {
            console.error('Failed to save stats to storage:', error);
        }
    }
    /**
     * 从文件加载统计信息
     * @private
     */
    static async loadStatsFromFile() {
        if (!MaxError.config.statsPersistence.filePath) {
            console.warn('Stats persistence file path not configured');
            return null;
        }

        try {
            const fs = await import('fs').then(m => m.default);
            if (fs.existsSync(MaxError.config.statsPersistence.filePath)) {
                const data = fs.readFileSync(MaxError.config.statsPersistence.filePath, 'utf8');
                if (!data) {
                    return null;
                }
                return JSON.parse(data);
            }
            return null;
        } catch (error) {
            console.error('Failed to read stats from file:', error);
            return null;
        }
    }
    /**
     * 保存统计信息到文件
     * @private
     */
    static async saveStatsToFile() {
        if (!MaxError.config.statsPersistence.filePath) {
            console.warn('Stats persistence file path not configured');
            return;
        }
        try {
            const fs = await import('fs').then(m => m.default);
            const path = await import('path').then(m => m.default);
            const dirPath = path.dirname(MaxError.config.statsPersistence.filePath);
            if (!fs.existsSync(dirPath)) {
                await fs.promises.mkdir(dirPath, { recursive: true });
            }
            const data = JSON.stringify(MaxError.errorStats, null, 2);
            await fs.promises.writeFile(MaxError.config.statsPersistence.filePath, data, 'utf8');
        } catch (error) {
            console.error('Failed to write stats to file:', error);
        }
    }
    /**
     * 从数据库加载统计信息
     * @private
     */
    static async loadStatsFromDatabase() {
        try {
            if (!MaxError.config.statsPersistence.dbConnection) {
                console.warn('Database connection not configured for stats persistence');
                return null;
            }

            // 检查是否有自定义的加载回调
            if (MaxError.config.statsPersistence.loadCallback &&
                typeof MaxError.config.statsPersistence.loadCallback === 'function') {
                try {
                    return await MaxError.config.statsPersistence.loadCallback(MaxError.config.statsPersistence.dbConnection);
                } catch (error) {
                    console.error('Custom load callback failed:', error);
                    return null;
                }
            }
            // 如果没有自定义回调，使用默认的 MySQL 实现
            const connection = MaxError.config.statsPersistence.dbConnection;
            const tableName = MaxError.config.statsPersistence.tableName || 'error_stats';
            const queryPromise = (sql, params) => {
                return new Promise((resolve, reject) => {
                    connection.query(sql, params, (error, results) => {
                        if (error) reject(error);
                        else resolve(results);
                    });
                });
            };
            try {
                const result = await queryPromise(
                    `SELECT stats_data FROM ${tableName} WHERE id = ?`,
                    ['global_stats']
                );

                if (result.length > 0) {
                    return JSON.parse(result[0].stats_data);
                }
                return null;
            } catch (error) {
                if (error.code === 'ER_NO_SUCH_TABLE') {
                    await this.createDefaultMySQLTable(connection, tableName);
                    return null;
                }
                throw error;
            }
        } catch (error) {
            return this.handleDatabaseOperationError(error, 'loadStatsFromDatabase', {
                connection: MaxError.config.statsPersistence.dbConnection,
                tableName: MaxError.config.statsPersistence.tableName || 'error_stats'
            });
        }
    }
    /**
     * 保存统计信息到数据库
     * @private
     */
    static async saveStatsToDatabase() {
        try {
            if (!MaxError.config.statsPersistence.dbConnection) {
                console.warn('Database connection not configured for stats persistence');
                return;
            }

            // 检查是否有自定义的保存回调
            if (MaxError.config.statsPersistence.saveCallback &&
                typeof MaxError.config.statsPersistence.saveCallback === 'function') {
                try {
                    await MaxError.config.statsPersistence.saveCallback(
                        MaxError.config.statsPersistence.dbConnection,
                        MaxError.errorStats
                    );
                    return;
                } catch (error) {
                    console.error('Custom save callback failed:', error);
                    return;
                }
            }
            // 如果没有自定义回调，使用默认的 MySQL 实现
            const connection = MaxError.config.statsPersistence.dbConnection;
            const tableName = MaxError.config.statsPersistence.tableName || 'error_stats';
            // 创建表（如果不存在）
            await this.createDefaultMySQLTable(connection, tableName);
            const queryPromise = (sql, params) => {
                return new Promise((resolve, reject) => {
                    connection.query(sql, params, (error, results) => {
                        if (error) reject(error);
                        else resolve(results);
                    });
                });
            };
            const statsData = JSON.stringify(MaxError.errorStats);
            const updatedAt = new Date();
            const sql = `
                INSERT INTO ${tableName} (id, stats_data, updated_at)
                VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE
                stats_data = VALUES(stats_data),
                updated_at = VALUES(updated_at)
            `;
            await queryPromise(sql, ['global_stats', statsData, updatedAt]);
        } catch (error) {
            return this.handleDatabaseOperationError(error, 'saveStatsToDatabase', {
                errorStats: MaxError.errorStats,
                connection: MaxError.config.statsPersistence.dbConnection,
                tableName: MaxError.config.statsPersistence.tableName || 'error_stats'
            });
        }
    }
    /**
     * 创建默认的 MySQL 表
     * @private
     */
    static async createDefaultMySQLTable(connection, tableName) {
        const sql = `
            CREATE TABLE IF NOT EXISTS ${tableName} (
                id VARCHAR(255) PRIMARY KEY,
                stats_data LONGTEXT,
                updated_at DATETIME
            )
        `;
        return new Promise((resolve, reject) => {
            connection.query(sql, (error) => {
                if (error) reject(error);
                else resolve();
            });
        });
    }
    /**
     * 通用的数据库操作错误处理函数
     * @private
     */
    static handleDatabaseOperationError(error, operation, additionalInfo) {
        let errorCallback;
        if (operation === 'loadStatsFromDatabase') {
            errorCallback = MaxError.config.statsPersistence.loadErrorCallback;
        } else if (operation === 'saveStatsToDatabase') {
            errorCallback = MaxError.config.statsPersistence.saveErrorCallback;
        }
        if (errorCallback && typeof errorCallback === 'function') {
            errorCallback({
                error: error,
                operation: operation,
                ...additionalInfo
            });
        } else {
            console.error(`Failed to ${operation.replace('StatsFromDatabase', '').toLowerCase()} stats from database:`, error);
        }
        return operation === 'loadStatsFromDatabase' ? null : undefined;
    }
    /**
     * 清空统计信息
     */
    static resetStats() {
        this.errorStats = {
            total: 0,
            byCategory: {},
            byStatusCode: {},
            byLevel: {},
            byTime: {
                byMinute: {},
                byHour: {},
                byDay: {}
            }
        };
        this._rateLimitWindows.clear();
        this._aggregationMap.clear();
    }
    /**
     * 应用关闭前清理工作
     */
    static async cleanup() {
        // 强制保存当前统计信息
        await this.forceSaveStats();
        // 停止定时器
        this.stopStatsPersistence();
        // 清理防抖定时器
        if (MaxError.debounceTimer) {
            clearTimeout(MaxError.debounceTimer);
        }
    }
    /**
     * @param {string} message - 错误信息
     * @param {string} originalMessage - 原始错误摘要
     * @param {number} statusCode - 错误状态码
     * @param {object} details - 错误详情
     * @param {object} options - 配置选项
     * @param {object} [options.initialContext={}] - 初始上下文信息
     * @param {boolean} [options.captureStackTrace=false] - 是否捕获堆栈跟踪
     * @param {boolean} [options.captureTimestamp=false] - 是否捕获时间戳
     * @param {boolean} [options.captureEnvironment=false] - 是否捕获环境信息
     * @param {boolean} [options.captureContext=false] - 是否捕获上下文信息
     * @param {boolean} [options.captureMetrics=false] - 是否捕获性能指标
     * @param {string} [options.category=ErrorCategory.SYSTEM] - 错误类别
     * @param {number} [options.level=ErrorLevel.ERROR] - 错误级别
     */
    constructor(message = null, originalMessage, statusCode, details, options = {}) {
        super(originalMessage);
        this.name = this.constructor.name;
        this.customMessage = message;
        this.originalMessage = originalMessage;
        this.statusCode = statusCode;
        this.details = details || {};
        // 验证并初始化配置
        MaxError.validateAndInitConfig();
        // 合并默认配置选项
        const config = {
            captureStackTrace: MaxError.config.defaultCaptureOptions?.captureStackTrace ?? false,
            captureTimestamp: MaxError.config.defaultCaptureOptions?.captureTimestamp ?? false,
            captureEnvironment: MaxError.config.defaultCaptureOptions?.captureEnvironment ?? false,
            captureContext: MaxError.config.defaultCaptureOptions?.captureContext ?? false,
            captureMetrics: MaxError.config.defaultCaptureOptions?.captureMetrics ?? false,
            category: options.category ?? (typeof ErrorCategory !== 'undefined' && ErrorCategory.SYSTEM) ?? 'system',
            level: options.level ?? (typeof ErrorLevel !== 'undefined' && ErrorLevel.ERROR) ?? 3,
            metricsCollection: MaxError.config.performance?.metricsCollection ?? false,
            initialContext: MaxError.config.defaultContext ?? {},
            ...options
        };

        this.category = config.category;
        this.level = config.level;

        // 根据配置选项决定是否采集各项信息
        if (config.captureTimestamp) {
            this.timestamp = Date.now();
        }
        if (config.captureEnvironment) {
            this.environment = process.env.NODE_ENV || 'development';
        }
        if (config.captureContext) {
            this.context = {
                ...MaxError.config.defaultContext,
                ...options.initialContext,
                timestamp: Date.now(),
            };
        }
        if (config.captureStackTrace) {
            const stackInfo = this.parseStack(new Error().stack);
            this.fileName = stackInfo.fileName;
            this.lineNumber = stackInfo.lineNumber;
            this.columnNumber = stackInfo.columnNumber;
        }
        if (config.captureMetrics &&
            MaxError.config.performance &&
            MaxError.config.performance.metricsCollection) {
            this.metrics = null;
        }
        // 生成错误指纹
        this.fingerprint = MaxError.generateFingerprint(this);

        // 限流检查
        this.rateLimited = MaxError.isRateLimited(this.fingerprint);

        // 错误聚合
        const aggregation = MaxError.aggregate(this, this.fingerprint);
        this.aggregationCount = aggregation.count;
        this.isFirstOccurrence = aggregation.isFirst;

        // 对 details 进行脱敏
        if (MaxError.config.sanitizer?.enabled) {
            this.details = MaxError.sanitize(this.details);
        }

        // 初始化统计信息
        if (MaxError.errorStats.total === 0 ||
            (MaxError.config.statsPersistence && MaxError.config.statsPersistence.refreshOnInit)) {
            MaxError.initializeStats();
        }
        // 更新统计信息
        MaxError.incrementStats(this);
    }
    /**
     * 获取时间键
     * @param {number} timestamp - 时间戳
     * @param {'minute'|'hour'|'day'} period - 时间段类型
     * @returns {string} 时间键
     */
    static getTimeKey(timestamp, period) {
        const date = new Date(timestamp);
        const padZero = (num) => String(num).padStart(2, '0');

        const year = date.getFullYear();
        const month = padZero(date.getMonth() + 1);
        const day = padZero(date.getDate());
        const hour = padZero(date.getHours());
        const minute = padZero(date.getMinutes());
        switch (period) {
            case 'minute':
                return `${year}-${month}-${day} ${hour}:${minute}`;
            case 'hour':
                return `${year}-${month}-${day} ${hour}`;
            case 'day':
                return `${year}-${month}-${day}`;
            default:
                return `${year}-${month}-${day}`;
        }
    }
    /**
     * 更新错误统计
     * @param {MaxError} error - 错误实例
     */
    static incrementStats(error) {
        // 标记统计数据已改变
        MaxError.statsChanged = true;

        const timestamp = error.timestamp || Date.now();
        if (MaxError.config.statsPersistence && MaxError.config.statsPersistence.refreshOnIncrement) {
            MaxError.loadStatsFromStorage()
                .then(persistedStats => {
                    if (persistedStats) {
                        // 合并持久化的统计数据和当前内存中的统计数据
                        MaxError.errorStats = {
                            total: (persistedStats.total || 0) + 1,
                            byCategory: {
                                ...persistedStats.byCategory,
                                [error.category]: ((persistedStats.byCategory && persistedStats.byCategory[error.category]) || 0) + 1
                            },
                            byStatusCode: {
                                ...persistedStats.byStatusCode,
                                [error.statusCode]: ((persistedStats.byStatusCode && persistedStats.byStatusCode[error.statusCode]) || 0) + 1
                            },
                            byLevel: {
                                ...persistedStats.byLevel,
                                [error.level]: ((persistedStats.byLevel && persistedStats.byLevel[error.level]) || 0) + 1
                            },
                            byTime: {
                                byMinute: {
                                    ...persistedStats.byTime?.byMinute || {},
                                    [MaxError.getTimeKey(timestamp, 'minute')]: ((persistedStats.byTime?.byMinute && persistedStats.byTime.byMinute[MaxError.getTimeKey(timestamp, 'minute')]) || 0) + 1
                                },
                                byHour: {
                                    ...persistedStats.byTime?.byHour || {},
                                    [MaxError.getTimeKey(timestamp, 'hour')]: ((persistedStats.byTime?.byHour && persistedStats.byTime.byHour[MaxError.getTimeKey(timestamp, 'hour')]) || 0) + 1
                                },
                                byDay: {
                                    ...persistedStats.byTime?.byDay || {},
                                    [MaxError.getTimeKey(timestamp, 'day')]: ((persistedStats.byTime?.byDay && persistedStats.byTime.byDay[MaxError.getTimeKey(timestamp, 'day')]) || 0) + 1
                                }
                            }
                        };
                    } else {
                        // 如果没有持久化数据，使用当前内存数据
                        MaxError.updateStatsInternal(error, timestamp);
                    }
                })
                .catch(err => {
                    console.error('Failed to load stats from storage during increment:', err);
                    // 即使加载失败，也要继续执行基本的统计更新
                    MaxError.updateStatsInternal(error, timestamp);
                });
            if (MaxError.config.statsPersistence && MaxError.config.statsPersistence.immediateSave) {
                MaxError.saveStats();
            }
            return;
        }
        // 默认情况下的统计更新
        MaxError.updateStatsInternal(error, timestamp);

        if (MaxError.config.statsPersistence && MaxError.config.statsPersistence.immediateSave) {
            const debounceInterval = MaxError.config.statsPersistence.debounceInterval || 1000;
            MaxError.saveStatsWithDebounce(debounceInterval);
        }
    }
    /**
     * 内部统计更新方法
     * @private
     * @param {MaxError} error - 错误实例
     * @param {number} timestamp - 时间戳
     */
    static updateStatsInternal(error, timestamp) {
        MaxError.errorStats.total++;
        MaxError.errorStats.byCategory[error.category] = (MaxError.errorStats.byCategory[error.category] || 0) + 1;
        MaxError.errorStats.byStatusCode[error.statusCode] = (MaxError.errorStats.byStatusCode[error.statusCode] || 0) + 1;
        MaxError.errorStats.byLevel[error.level] = (MaxError.errorStats.byLevel[error.level] || 0) + 1;

        // 更新时间维度统计
        const minuteKey = MaxError.getTimeKey(timestamp, 'minute');
        const hourKey = MaxError.getTimeKey(timestamp, 'hour');
        const dayKey = MaxError.getTimeKey(timestamp, 'day');

        MaxError.errorStats.byTime.byMinute[minuteKey] = (MaxError.errorStats.byTime.byMinute[minuteKey] || 0) + 1;
        MaxError.errorStats.byTime.byHour[hourKey] = (MaxError.errorStats.byTime.byHour[hourKey] || 0) + 1;
        MaxError.errorStats.byTime.byDay[dayKey] = (MaxError.errorStats.byTime.byDay[dayKey] || 0) + 1;

        MaxError.statsChanged = true;
    }
    /**
     * 生成统计信息的哈希值，用于比较是否发生变更
     * @private
     */
    static generateStatsHash() {
        const statsForHash = {
            total: MaxError.errorStats.total,
            byCategory: MaxError.errorStats.byCategory,
            byStatusCode: MaxError.errorStats.byStatusCode,
            byLevel: MaxError.errorStats.byLevel,
            byTime: {
                byMinute: MaxError.errorStats.byTime.byMinute,
                byHour: MaxError.errorStats.byTime.byHour,
                byDay: MaxError.errorStats.byTime.byDay
            }
        };
        return JSON.stringify(statsForHash);
    }
    /**
     * 检查统计信息是否真正发生了变化
     * @private
     */
    static hasStatsChanged() {
        const currentStatsHash = MaxError.generateStatsHash();
        if (MaxError.lastSavedStatsHash === null) {
            MaxError.lastSavedStatsHash = currentStatsHash;
            return true;
        }

        const hasChanged = currentStatsHash !== MaxError.lastSavedStatsHash;
        if (hasChanged) {
            MaxError.lastSavedStatsHash = currentStatsHash;
        }

        return hasChanged;
    }
    /**
     * 解析堆栈跟踪信息
     * @param {string} stack - 堆栈字符串
     * @return {object} 包含文件名、行号和列号的对象
     */
    parseStack(stack) {
        if (!stack) return { fileName: null, lineNumber: null, columnNumber: null };
        const stackLines = stack.split('\n');
        for (let i = 1; i < stackLines.length; i++) {
            const line = stackLines[i].trim();
            const match = line.match(/at\s+.*\((.+):(\d+):(\d+)\)|at\s+(.+):(\d+):(\d+)|at\s+\S+\s+\((.+):(\d+):(\d+)\)/);
            if (match) {
                const filePath = match[1] || match[4] || match[7];
                const lineNum = parseInt(match[2] || match[5] || match[8]);
                const colNum = parseInt(match[3] || match[6] || match[9]);
                // 排除 MaxError 构造函数本身的位置
                if (!filePath.includes('MaxError.js')) {
                    return {
                        fileName: filePath,
                        lineNumber: lineNum,
                        columnNumber: colNum
                    };
                }
            }
        }
        return { fileName: null, lineNumber: null, columnNumber: null };
    }
    /**
     * 添加上下文信息
     * @param {string} key - 上下文键
     * @param {*} value - 上下文值
     */
    addContext(key, value) {
        if (this.context !== undefined) {
            this.context[key] = value;
        }
        return this;
    }
    /**
     * 获取上下文信息
     * @param {string} key - 上下文键
     */
    getContext(key) {
        return this.context?.[key];
    }
    /**
     * 设置错误原因（错误链）
     * @param {Error} cause - 导致此错误的原因
     */
    setCause(cause) {
        this.cause = cause;
        return this;
    }

    /**
     * 获取完整的错误链
     */
    getErrorChain() {
        const chain = [this];
        let current = this.cause;
        while (current) {
            chain.push(current);
            current = current.cause;
        }
        return chain;
    }
    /**
     * 收集性能指标
     * @param {string} operation - 操作名称
     * @param {number} startTime - 开始时间
     * @param {number} endTime - 结束时间
     */
    collectMetrics(operation, startTime, endTime) {
        if (this.metrics !== undefined) {
            this.metrics = {
                operation,
                duration: endTime - startTime,
                timestamp: Date.now()
            };
        }
        return this;
    }
    /**
     * 注册恢复策略
     * @param {function} recoveryFn - 恢复函数
     * @param {number} maxAttempts - 最大尝试次数
     */
    registerRecovery(recoveryFn, maxAttempts = MaxError.config.performance.maxRecoveryAttempts) {
        this.recovery = {
            fn: recoveryFn,
            maxAttempts,
            attempts: 0
        };
        return this;
    }
    /**
     * 尝试恢复
     */
    async attemptRecovery() {
        if (!this.recovery) return false;
        if (this.recovery.attempts < this.recovery.maxAttempts) {
            this.recovery.attempts++;
            try {
                await this.recovery.fn();
                return true;
            } catch (e) {
                console.error(`Recovery attempt ${this.recovery.attempts} failed:`, e);
            }
        }
        return false;
    }
    /**
    * 检查错误是否匹配过滤条件
    * @param {object} filter - 过滤条件
    * @param {Array<string>} [filter.categories] - 要匹配的错误类别数组
    * @param {Array<number>} [filter.levels] - 要匹配的错误级别数组
    * @param {Array<number>} [filter.statusCodes] - 要匹配的状态码数组
    * @returns {boolean} 是否匹配过滤条件
    */
    matchesFilter(filter) {
        if (!filter) return true;
        // 检查类别过滤
        if (filter.categories && Array.isArray(filter.categories) &&
            filter.categories.length > 0 && !filter.categories.includes(this.category)) {
            return false;
        }
        // 检查级别过滤
        if (filter.levels && Array.isArray(filter.levels) &&
            filter.levels.length > 0 && !filter.levels.includes(this.level)) {
            return false;
        }
        // 检查状态码过滤
        if (filter.statusCodes && Array.isArray(filter.statusCodes) &&
            filter.statusCodes.length > 0 && !filter.statusCodes.includes(this.statusCode)) {
            return false;
        }
        return true;
    }

    /**
     * 处理错误
     * @param {object} [res] - 响应对象（可选）
     * @param {string} typeTime - 时间处理类型
     * @param {object} eventTime - 时间处理事件
     * @param {object} options - 配置选项
     */
    handle(res, typeTime, eventTime, options = {}) {
        // 如果被限流，跳过日志输出
        if (this.rateLimited) return;

        const errorTime = this.getDate(typeTime, eventTime);
        const errorData = {
            time: errorTime,
            message: this.customMessage,
            originalMessage: this.originalMessage,
            statusCode: this.statusCode,
            details: this.details,
            category: this.category,
            level: this.level,
        };
        // 错误码
        if (this.errorCode) {
            errorData.errorCode = this.errorCode;
        }
        // 聚合信息
        if (this.aggregationCount > 1) {
            errorData.aggregationCount = this.aggregationCount;
        }
        // 添加可选的扩展信息
        if (this.timestamp !== undefined) {
            errorData.timestamp = this.timestamp;
        }
        if (this.environment !== undefined) {
            errorData.environment = this.environment;
        }
        if (this.context !== undefined) {
            errorData.context = this.context;
        }
        if (this.fileName !== undefined) {
            errorData.errorFile = {
                fileName: this.fileName,
                lineNumber: this.lineNumber,
                columnNumber: this.columnNumber,
            };
        }
        if (this.metrics !== undefined) {
            errorData.metrics = this.metrics;
        }

        // 对最终输出数据进行脱敏
        const sanitizedErrorData = MaxError.sanitize(errorData);

        // 合并配置选项
        const logOptions = {
            ...MaxError.config.defaultLogConfig,
            ...options
        };
        // 记录错误日志
        const includeStack = options.includeStack !== undefined
            ? options.includeStack
            : (this.category === (ErrorCategory?.NETWORK || 'network')
                ? MaxError.config.networkErrorConfig?.includeStackTrace
                : false);

        this.errorLog(errorTime, sanitizedErrorData, {
            includeStack,
            outputType: logOptions.outputType,
            filePath: logOptions.filePath,
            formatJson: logOptions.formatJson
        });
        // 仅在网络错误类别且存在响应对象时发送HTTP响应
        if (this.category === (ErrorCategory?.NETWORK || 'network') && res && res !== null) {
            const responseFormat = {
                ...MaxError.config.networkErrorConfig.responseFormat,
                type: this.category,
                message: this.message || this.customMessage,
                errorTime: errorTime
            };
            if (this.errorCode) {
                responseFormat.errorCode = this.errorCode;
            }
            res.status(this.statusCode).json(responseFormat);
        }
    }

    /**
     * 获取当前时间
     * @description 默认使用 new Date().toLocaleString()，type为"quote"时，可根据不同配置返回不同类型的时间格式
     * @param {string} type - 类型标识，"quote"时启用高级时间配置
     * @param {object|function|string} eventTime - 时间配置
     * @param {'datetime'|'timestamp'|'iso'|'localeDateString'|'localeTimeString'} [eventTime.type='datetime'] - 时间格式类型
     * @param {function} [eventTime.customFunction] - 自定义时间获取函数
     * @param {object} [eventTime.localeOptions] - 本地化选项，用于toLocaleString方法
     * @param {string|string[]} [eventTime.locales] - 本地化区域设置
     * @return {string|number|Date|any} 根据配置返回相应的时间格式
     */
    getDate(type, eventTime) {
        if (type !== "quote") {
            return new Date().toLocaleString();
        }
        if (typeof eventTime === 'function') {
            return eventTime();
        }
        if (typeof eventTime === 'string') {
            return eventTime;
        }
        if (eventTime && typeof eventTime === 'object') {
            const {
                type: eventType = 'datetime',
                customFunction,
                localeOptions,
                locales = undefined
            } = eventTime;
            if (customFunction && typeof customFunction === 'function') {
                return customFunction();
            }
            const now = new Date();
            switch (eventType) {
                case 'timestamp':
                    return now.getTime();
                case 'iso':
                    return now.toISOString();
                case 'localeDateString':
                    return now.toLocaleDateString(locales, localeOptions);
                case 'localeTimeString':
                    return now.toLocaleTimeString(locales, localeOptions);
                case 'datetime':
                default:
                    return now.toLocaleString(locales, localeOptions);
            }
        }
        return new Date().toLocaleString();
    }

    /**
     * 错误日志
     * @param {string} errorTime - 时间
     * @param {object} errorData - 错误数据
     * @param {object} options - 日志选项
     * @param {'console'|'file'|'remote'} options.outputType - 输出类型
     * @param {string} options.filePath - 文件输出路径（当outputType为'file'时）
     * @param {boolean} options.formatJson - 是否以JSON.stringify 格式输出
     */
    async errorLog(errorTime, errorData, options = {}) {
        const mergedOptions = {
            ...MaxError.config.defaultLogConfig,
            ...options
        };
        const {
            outputType,
            filePath,
            formatJson
        } = mergedOptions;
        switch (outputType) {
            case 'console':
                this.logToConsole(errorTime, errorData, formatJson);
                break;
            case 'file':
                this.logToFile(errorTime, errorData, filePath, formatJson);
                break;
            case 'remote':
                this.logToRemote(errorTime, errorData, formatJson);
                break;
            default:
                this.logToConsole(errorTime, errorData, formatJson);
        }
    }

    /**
     * 控制台日志输出
     * @private
     */
    async logToConsole(errorTime, errorData, formatJson) {
        const formattedOutput = `${errorTime}|MaxError`;
        if (formatJson) {
            console.log('\x1b[41m\x1b[37m%s\x1b[0m', ` ${formattedOutput} `);
            console.log(JSON.stringify(errorData, null, 2));
        } else {
            console.log('\x1b[41m\x1b[37m%s\x1b[0m', ` ${formattedOutput} `, errorData);
        }
    }
    /**
     * 文件日志输出
     * @private
     */
    async logToFile(errorTime, errorData, filePath, formatJson) {
        try {
            const fs = await import('fs').then(m => m.default);
            const path = await import('path').then(m => m.default);
            const dirPath = path.dirname(filePath);
            if (!fs.existsSync(dirPath)) {
                await fs.promises.mkdir(dirPath, { recursive: true });
            }
            if (fs.existsSync(filePath)) {
                const stats = await fs.promises.stat(filePath);
                if (stats.size > MaxError.config.logRetention.maxFileSize) {
                    await this.rotateLogFile(filePath);
                }
            }
            const logEntry = formatJson
                ? `${errorTime}|MaxError|${JSON.stringify(errorData)}\n`
                : `${errorTime}|MaxError|${JSON.stringify(errorData, null, 2)}\n`;
            await fs.promises.appendFile(filePath, logEntry);
        } catch (err) {
            console.error('Failed to write to log file:', err);
            if (MaxError.config.logRetention && typeof MaxError.config.logRetention.onError === 'function') {
                // 调用自定义的错误处理函数
                MaxError.config.logRetention.onError({
                    error: err,
                    errorTime,
                    errorData,
                    filePath,
                    formatJson
                });
            } else {
                // 默认处理方式
                console.log('Failed to write to log file:', err);
            }
        }
    }
    /**
     * 轮转日志文件
     * @private
     */
    async rotateLogFile(filePath) {
        const fs = await import('fs').then(m => m.default);
        const path = await import('path').then(m => m.default);
        const backupPath = `${filePath}.${new Date().toISOString().split('T')[0]}.bak`;
        if (fs.existsSync(filePath)) {
            fs.renameSync(filePath, backupPath);
        }
        const dirPath = path.dirname(filePath);
        const baseName = path.basename(filePath);
        const files = fs.readdirSync(dirPath);
        const backups = files.filter(f => f.startsWith(baseName) && f.endsWith('.bak'));
        if (backups.length > MaxError.config.logRetention.backupCount) {
            backups.sort().slice(0, backups.length - MaxError.config.logRetention.backupCount)
                .forEach(file => fs.unlinkSync(path.join(dirPath, file)));
        }
    }
    /**
     * 远程日志输出
     * @private
     */
    async logToRemote(errorTime, errorData) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), MaxError.config.remoteLogging.timeout);
        try {
            const response = await fetch(MaxError.config.remoteLogging.endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    timestamp: errorTime,
                    error: errorData,
                    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'server-side',
                    url: typeof window !== 'undefined' ? window.location.href : 'server-side'
                }),
                signal: controller.signal
            });
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
        } catch (err) {
            if (err.name === 'AbortError') {
                console.error('Remote logging request timed out:', err);
                // 调用用户自定义的失败处理回调
                if (MaxError.config.remoteLogging.onFailure) {
                    MaxError.config.remoteLogging.onFailure({
                        type: 'TIMEOUT',
                        error: err,
                        errorData,
                        timestamp: errorTime
                    });
                }
            } else {
                console.error('Failed to send error to remote service:', err);
                // 调用用户自定义的失败处理回调
                if (MaxError.config.remoteLogging.onFailure) {
                    MaxError.config.remoteLogging.onFailure({
                        type: 'NETWORK_ERROR',
                        error: err,
                        errorData,
                        timestamp: errorTime
                    });
                }
            }
        } finally {
            clearTimeout(timeoutId);
        }
    }
}
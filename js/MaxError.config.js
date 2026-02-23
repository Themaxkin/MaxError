// MaxError.config.js
export const MaxErrorConfig = {
    // 默认日志配置
    defaultLogConfig: {
        outputType: 'console',                       // 默认输出类型: console | file | remote
        filePath: './logs/error.log',                // 默认日志文件路径
        formatJson: false,                           // 是否输出为JSON.toString()
    },
    // 错误类别配置
    categories: {
        SYSTEM: 'system',
        BUSINESS: 'business',
        NETWORK: 'network',
        VALIDATION: 'validation',
        SECURITY: 'security',
        DATABASE: 'database',
        AUTHENTICATION: 'authentication',
        TIMEOUT: 'timeout'
    },
    // 错误级别配置
    levels: {
        DEBUG: 0,
        INFO: 1,
        WARNING: 2,
        ERROR: 3,
        CRITICAL: 4
    },
    // 默认捕获选项
    defaultCaptureOptions: {
        captureStackTrace: true,
        captureTimestamp: true,
        captureEnvironment: true,
        captureContext: true,
        captureMetrics: true,
    },
    // 网络错误默认配置
    networkErrorConfig: {
        includeStackTrace: false,               // 网络错误是否包含堆栈跟踪
        responseFormat: {                       // 网络错误响应格式
            success: false,
            data: null,
        }
    },
    // 性能监控配置
    performance: {
        metricsCollection: true,                // 是否启用性能指标收集
        maxRecoveryAttempts: 3,                 // 最大恢复尝试次数
    },
    // 日志保留配置
    logRetention: {
        maxFileSize: 10 * 1024 * 1024,          // 最大文件大小 (10MB)
        backupCount: 5,                         // 备份文件数量
        onError: function (errorInfo) {         // 自定义报错处理
            // errorInfo 包含以下属性：
            // - error: 原始错误对象
            // - errorTime: 错误时间
            // - errorData: 错误数据
            // - filePath: 尝试写入的文件路径
            // - formatJson: 是否使用JSON格式
        },
    },
    // 远程日志配置
    remoteLogging: {
        endpoint: '/api/v1/error-report',          // 远程报告端点
        timeout: 5000,                             // 请求超时时间
        onFailure: async function (errorInfo) {    // 自定义失败处理
            // errorInfo 包含以下属性：
            // - type: 失败类型
            // - error: 原始错误对象
            // - errorData: 错误数据
            // - timestamp: 错误时间
        },
    },
    // 默认上下文信息
    defaultContext: {
        userId: null,
        sessionId: null,
        ipAddress: null,
        userAgent: null,
    },
    // 限流配置
    rateLimiting: {
        enabled: true,                              // 是否启用限流
        windowMs: 60000,                            // 滑动窗口大小（毫秒），默认 1 分钟
        maxPerWindow: 100,                          // 每个窗口内同一指纹最大允许次数
        onRateLimited: null,                        // 被限流时的回调 (fingerprint, count) => {}
    },
    // 脱敏配置
    sanitizer: {
        enabled: true,                              // 是否启用自动脱敏
        fields: [                                   // 需要脱敏的字段名（不区分大小写）
            'password', 'passwd', 'secret', 'token',
            'authorization', 'cookie', 'session',
            'creditCard', 'credit_card', 'cardNumber', 'card_number',
            'ssn', 'idCard', 'id_card',
        ],
        patterns: [                                 // 正则脱敏规则
            { regex: /\b\d{15,19}\b/g, replacement: '***CARD***' },                         // 银行卡号
            { regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, replacement: '***EMAIL***' },  // 邮箱
            { regex: /\b1[3-9]\d{9}\b/g, replacement: '***PHONE***' },                      // +86手机号
        ],
        replacement: '******',                      // 字段值脱敏替换文本
        customSanitizer: null,                      // 自定义脱敏函数 (data) => sanitizedData
    },
    // 错误聚合配置
    aggregation: {
        enabled: true,                              // 是否启用错误聚合
        windowMs: 60000,                            // 聚合窗口大小（毫秒）
        maxFingerprints: 1000,                      // 最大追踪指纹数（防止内存泄漏）
        onAggregated: null,                         // 聚合回调 (fingerprint, count, firstError) => {}
    },
    // 错误码配置
    errorCodes: {
        enabled: true,                              // 是否启用错误码体系
        prefix: 'ERR',                              // 错误码前缀
        separator: '_',                             // 分隔符
        registry: {                                 // 错误码注册表 { code: { message, statusCode, category, level } }
            // 示例:
            // 'AUTH_001': { message: '用户未认证', statusCode: 401, category: 'authentication', level: 2 },
            // 'AUTH_002': { message: '令牌已过期', statusCode: 401, category: 'authentication', level: 2 },
            // 'DB_001':   { message: '数据库连接失败', statusCode: 500, category: 'database', level: 4 },
        },
    },
    // 中间件配置
    middleware: {
        captureUnhandled: true,                     // 是否捕获未处理异常
        defaultCategory: 'system',                  // 中间件捕获错误的默认类别
        defaultLevel: 3,                            // 中间件捕获错误的默认级别
        exposeDetails: false,                       // 是否在 HTTP 响应中暴露错误详情（生产环境建议 false）
        onError: null,                              // 自定义错误处理回调 (error, req, res) => {}
    },
    // 统计信息配置
    statsPersistence: {
        enabled: true,                                  // 启用统计持久化
        storageType: 'file',                            // 存储类型: 'file' 或 'database'
        filePath: './data/error-stats.json',            // 文件路径（当 storageType 为 'file' 时）
        interval: 1000 * 60 * 5,                        // 持久化间隔（毫秒）
        refreshOnInit: false,                           // 是否在每次初始化时都从存储刷新数据
        refreshOnIncrement: true,                       // 是否在每次增加统计时都刷新数据
        immediateSave: true,                            // 立即保存更改
        // 数据库配置（当 storageType 为 'database' 时）
        dbConnection: null,                             // 数据库连接对象
        collectionName: 'error_stats',                  // 集合名称
        tableName: 'error_stats',                       // 表名（可选，默认为 'error_stats'）
        skipUnchanged: true,                            // 是否跳过未改变的统计数据
        saveInterval: 2000,                             // 防抖间隔（毫秒）
        minChangeThreshold: 5,                          // 最小改变阈值
        saveCallback: async (client) => { },            // 自定义保存回调
        loadCallback: async (client, statsData) => { }, // 自定义加载回调
        saveErrorCallback: function (errorInfo) {       // 自定义保存错误处理回调
            // errorInfo 包含以下属性：
            // - error: 原始错误对象
            // - operation: 操作名称
            // - errorStats: 当前错误统计数据
            // - connection: 数据库连接对象
            // - tableName: 表名
        },
        loadErrorCallback: function (errorInfo) {       // 自定义加载错误处理回调
            // errorInfo 包含以下属性：
            // - error: 原始错误对象
            // - operation: 操作名称
            // - connection: 数据库连接对象
            // - tableName: 表名
        }
    },
};

export default MaxErrorConfig;
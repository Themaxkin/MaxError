/**
 * 敏感信息脱敏 — 自动过滤密码、手机号、邮箱等
 */
import { MaxError } from '../js/MaxError.js';

// 配置脱敏规则（默认配置已包含常见规则，这里演示自定义）
MaxError.loadConfig({
    sanitizer: {
        enabled: true,
        fields: [
            'password', 'token', 'secret', 'authorization',
            'creditCard', 'idCard', 'ssn',
        ],
        patterns: [
            { regex: /\b\d{15,19}\b/g, replacement: '***CARD***' },
            { regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, replacement: '***EMAIL***' },
            { regex: /\b1[3-9]\d{9}\b/g, replacement: '***PHONE***' },
            // 自定义: 身份证号脱敏
            { regex: /\b\d{17}[\dXx]\b/g, replacement: '***ID_CARD***' },
        ],
        replacement: '******',
    },
});

console.log('=== 脱敏演示 ===\n');

// 登录失败，details 中包含密码
try {
    throw new MaxError(
        '登录失败',
        'Invalid credentials',
        401,
        {
            username: 'zhangsan',
            password: 'MySecret123!',           // 会被自动脱敏
            token: 'eyJhbGciOiJIUzI1NiJ9...',  // 会被自动脱敏
            loginTime: '2026-01-15 10:30:00',
        },
        { category: 'authentication', level: 2 }
    );
} catch (e) {
    console.log('场景1 - 登录失败:');
    console.log('  password:', e.details.password);  // ******
    console.log('  token:', e.details.token);        // ******
    console.log('  username:', e.details.username);  // zhangsan (不脱敏)
    console.log();
}

// 字符串中的敏感信息
try {
    throw new MaxError(
        '用户信息处理失败',
        'Failed to process user data',
        500,
        {
            rawInput: '用户张三，手机 13812345678，邮箱 zhangsan@example.com',
            cardInfo: '银行卡号 6222021234567890123',
        },
        { category: 'system', level: 3 }
    );
} catch (e) {
    console.log('场景2 - 字符串脱敏:');
    console.log('  rawInput:', e.details.rawInput);
    console.log('  cardInfo:', e.details.cardInfo);
    console.log();
}

// 嵌套对象脱敏
try {
    throw new MaxError(
        '支付处理失败',
        'Payment processing error',
        500,
        {
            order: {
                orderId: 'ORD_001',
                payment: {
                    creditCard: '6222021234567890',
                    cvv: '123',
                },
            },
            user: {
                name: '李四',
                password: 'UserPass456',
                email: 'lisi@company.com',
            },
        },
        { category: 'business', level: 3 }
    );
} catch (e) {
    console.log('场景3 - 嵌套脱敏:');
    console.log(JSON.stringify(e.details, null, 2));
    console.log();
}

// 手动调用 sanitize
const sensitiveData = {
    apiKey: 'sk-1234567890abcdef',
    secret: 'my-secret-value',
    config: {
        endpoint: 'https://api.example.com',
        authorization: 'Bearer eyJhbGci...',
    },
    message: '联系人邮箱: admin@example.com，电话: 13900001111',
};

console.log('场景4 - 手动脱敏:');
console.log(JSON.stringify(MaxError.sanitize(sensitiveData), null, 2));

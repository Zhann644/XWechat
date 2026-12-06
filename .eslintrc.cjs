// ESLint 8 的 legacy 配置（eslintrc）。仓库只用 eslint 8.57 + @typescript-eslint v8，
// 没有装 flat config 需要的 @eslint/js / defineConfig，所以走 eslintrc 形式。
//
// 错误处理约定：store / 调用通道用 StoreResult、StoreCallResult 表达失败；
// 只有 Node 原生 API 会抛异常的地方就地 try/catch（server、client、module-graph…），
// 不集中封装成 guard 模块。
module.exports = {
  root: true,
  env: { node: true, es2022: true },
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
  plugins: ['@typescript-eslint'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
  ignorePatterns: ['dist/', 'node_modules/'],

  rules: {
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],

    // 单语句 if 不加大括号；多语句必须加。
    curly: ['error', 'multi'],

    // 跨目录一律走别名（@kernel/*、@utils/*），不许用 .. 往上爬。
    '@typescript-eslint/no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            group: ['..', '../**'],
            message: '禁止用 .. 相对导入，请改用别名：@kernel/*、@utils/*。',
          },
        ],
      },
    ],

    'no-restricted-syntax': [
      'error',
      // 1. 禁止 throw 语句
      {
        selector: 'ThrowStatement',
        message: '禁止使用 throw 语句，请通过返回值或 Result 类型表达错误。',
      },

      // 2. 禁止 new Promise 的 executor 使用第二个形参（reject）
      {
        selector:
          "NewExpression[callee.name='Promise'] > ArrowFunctionExpression > Identifier.params:nth-child(2)",
        message:
          '禁止在 new Promise 的 executor 中使用第二个参数（reject），请只使用 resolve。',
      },
      {
        selector:
          "NewExpression[callee.name='Promise'] > FunctionExpression > Identifier.params:nth-child(2)",
        message:
          '禁止在 new Promise 的 executor 中使用第二个参数（reject），请只使用 resolve。',
      },

      // 3. 禁止 Promise 的 .catch() 方法调用
      {
        selector: "CallExpression[callee.property.name='catch']",
        message:
          '禁止使用 Promise 的 .catch() 方法，请改用 async/await 配合 Result 模式处理错误。',
      },

      // 4. 禁止 .then() 的第二个参数（onRejected 回调）
      {
        selector:
          "CallExpression[callee.property.name='then'][arguments.length>1]",
        message:
          '禁止使用 .then() 的第二个参数（onRejected 回调），请只使用第一个参数，错误通过 Result 模式传递。',
      },

      // 5. 禁止 null 字面量
      {
        selector: "Literal[raw='null']",
        message: '禁止使用 null，请使用 undefined 代替。',
      },
    ],

    // 6. 禁止 Option / Result / null 作为类型
    '@typescript-eslint/no-restricted-types': [
      'error',
      {
        types: {
          Option: {
            message:
              '禁止将 Option 作为类型使用，请改用 undefined 或明确的联合类型。',
            suggest: ['undefined'],
          },
          Result: {
            message:
              '禁止将 Result 作为类型使用，请改用 undefined 或明确的联合类型。',
            suggest: ['undefined'],
          },
          null: {
            message: '禁止将 null 作为类型使用，直接删掉。',
          },
        },
      },
    ],
  },

  overrides: [
    {
      // Web 客户端和桥接层只能通过 gateway 协议访问，不能 import store 实现。
      files: ['web/server/**/*.ts', 'web/client/**/*.ts'],
      env: { node: true, browser: true, es2022: true },
      rules: {
        '@typescript-eslint/no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: [
                  '@kernel',
                  '@kernel/*',
                  '@stores',
                  '@stores/*',
                  '@utils',
                  '@utils/*',
                  '@helpers/*',
                  '@matrix/*',
                ],
                message:
                  'Web 客户端/桥接层只能通过 gateway 协议访问；禁止 import kernel/store 实现。',
              },
              {
                group: ['..', '../**'],
                message: 'web 内部跨目录请用明确的相对路径或别名。',
              },
            ],
          },
        ],
      },
    },
    {
      files: ['web/client/**/*.ts'],
      env: { browser: true, node: false, es2022: true },
    },
    {
      files: ['web/test/**/*.ts'],
      env: { node: true, browser: false, es2022: true },
      rules: {
        '@typescript-eslint/no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: [
                  '@kernel',
                  '@kernel/*',
                  '@stores',
                  '@stores/*',
                  '@helpers/*',
                  '@matrix/*',
                ],
                message:
                  'Web 测试通过 bridge/client 的公开入口访问，不直接 import store 实现。',
              },
            ],
          },
        ],
      },
    },
  ],
};

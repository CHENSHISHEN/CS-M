var path = require('path');
var HtmlWebpackPlugin = require('html-webpack-plugin');
var MiniCssExtractPlugin = require('mini-css-extract-plugin');
var CopyWebpackPlugin = require('copy-webpack-plugin');
var ScriptExtHtmlPlugin = require('script-ext-html-webpack-plugin');
var OptimizeCssAssetsPlugin = require('optimize-css-assets-webpack-plugin');

var platform = 'json';
if ([].concat(process.argv).splice(2, process.argv.length).includes('--web')) {
  platform = 'fetch';
}

var cpDir = [
  {
    from: path.resolve(__dirname, '../public'),
    to: path.resolve(__dirname, '../app/build')
  },
  // 随构建产物分发法律文件：LICENSE（上游木兰协议原文）、NOTICE（归属与本项目源码入口）、
  // THIRD_PARTY_NOTICES.md（第三方组件声明）。--web 与桌面构建均生效。
  {
    from: path.resolve(__dirname, '../LICENSE'),
    to: path.resolve(__dirname, '../app/build')
  },
  {
    from: path.resolve(__dirname, '../NOTICE'),
    to: path.resolve(__dirname, '../app/build')
  },
  {
    from: path.resolve(__dirname, '../THIRD_PARTY_NOTICES.md'),
    to: path.resolve(__dirname, '../app/build')
  }
];

if (platform === 'json') {
  cpDir.push({
    from: path.resolve(__dirname, '../src/main.js'),
    to: path.resolve(__dirname, '../app/build')
  });
  // AI Host（主进程 CommonJS，不打包进 renderer）：src/host/ai -> build/host/ai，
  // 与 src/main.js 的 require('./host/ai') 在开发/成品路径保持一致
  cpDir.push({
    from: path.resolve(__dirname, '../src/host/ai'),
    to: path.resolve(__dirname, '../app/build/host/ai')
  });
  // 主进程导航守卫（CommonJS，与 src/main.js 的 require('./lib/navigationGuard') 路径一致）及其依赖的外链白名单
  cpDir.push({
    from: path.resolve(__dirname, '../src/lib/navigationGuard.js'),
    to: path.resolve(__dirname, '../app/build/lib')
  });
  cpDir.push({
    from: path.resolve(__dirname, '../src/lib/safeExternal.js'),
    to: path.resolve(__dirname, '../app/build/lib')
  });
}

module.exports = {
  mode: "production",
  entry: {
    app: [require.resolve('@babel/polyfill'),
      path.resolve(__dirname, '../src/lib/Math'),
      path.resolve(__dirname, '../src/index')]
  },
  optimization: {
    splitChunks: {
      cacheGroups: {
        common: {
          name: "common",
          chunks: "all",
          minSize: 1,
          priority: 0
        },
        vendor: {
          name: "vendor",
          test: /[\\/]node_modules[\\/]/,
          chunks: "all",
          priority: 10
        }
      }
    }
  },
  output: {
    path: path.resolve(__dirname, '../app/build'),
    filename: "[name].[chunkhash:8].min.js"
  },
  plugins: [
    new HtmlWebpackPlugin({
      inject: true,
      template: path.resolve(__dirname, '../public/index.html'),
      filename: 'index.html',
      minify: {
        // 压缩html
        removeComments: true,
        collapseWhitespace: true,
        removeRedundantAttributes: true,
        useShortDoctype: true,
        removeEmptyAttributes: true,
        removeStyleLinkTypeAttributes: true,
        keepClosingSlash: true,
        minifyJS: true,
        minifyCSS: true,
        minifyURLs: true
      }
    }),
    new ScriptExtHtmlPlugin({
      defaultAttribute: 'defer'
    }),
    new OptimizeCssAssetsPlugin({
      // 压缩css
      assetNameRegExp: /\.css$/g,
      cssProcessor: require('postcss')([require('cssnano')({ preset: ['default', { discardComments: { removeAll: true } }] })]),
      canPrint: true
    }),
    new MiniCssExtractPlugin({
      filename: '[name].style.[hash].css',
    }),
    new CopyWebpackPlugin(cpDir)
  ],
  resolveLoader:{
    modules: ['node_modules','config']
  },
  resolve: {
    mainFields: ['browser', 'main'],
    alias: {
      'components': path.resolve(__dirname, '../src/components'),
      'style': path.resolve(__dirname, '../src/style/index.less')
    }
  },
  module: {
    rules: [
      {
        test: /worker\.js$/,
        exclude: /node_modules/,
        use: { loader: 'worker-loader' }
      },
      {
        test: /\.(js|tsx|jsx)$/,
        exclude: /node_modules/,
        loader: 'babel-loader'
      },
      {
        test: /\.(css|less)$/,
        loader: [
          {
            loader: MiniCssExtractPlugin.loader
          },
          { loader: "css-loader", options: { esModule: false } },
          { loader: "postcss-loader", options: { postcssOptions: { plugins: [ require('autoprefixer') ] }}},
          { loader: 'less-loader', options: {javascriptEnabled: true }}]
      },
      {
        test: /\.(png|jpg|svg|gif)$/,
        loader: 'url-loader',
        options: {
          limit: 8192
        }
      },
      {
        test: require.resolve('../src/lib/middle'),
        loader: "MiddleLoader?platform=" + platform + ""
      },
    ]
  },
  target: 'electron-renderer'
}

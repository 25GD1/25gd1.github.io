const http = require('http');
const net = require('net');

// ================= 配置区 =================
const TARGET_PORT = 3000; // 目标端口（你的真实服务端口，以后改这里）
const PROXY_PORT = 6666;  // 代理端口（花生壳映射的端口）
// ==========================================

// 1. 处理普通的 HTTP 请求
const server = http.createServer((req, res) => {
    const proxyReq = http.request({
        hostname: '127.0.0.1',
        port: TARGET_PORT,
        path: req.url,
        method: req.method,
        // 透传原有的请求头
        headers: req.headers
    }, (proxyRes) => {
        // 透传响应头和状态码
        res.writeHead(proxyRes.statusCode, proxyRes.headers);
        proxyRes.pipe(res);
    });

    proxyReq.on('error', (err) => {
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`[代理错误] 后端服务未启动？或端口不对？\n详细错误: ${err.message}`);
    });

    // 将请求体（比如 POST 数据）传给目标服务
    req.pipe(proxyReq);
});

// 2. 处理 WebSocket 请求（Upgrade 事件）
server.on('upgrade', (req, socket, head) => {
    // 建立到目标端口的 TCP 连接
    const targetSocket = net.connect(TARGET_PORT, '127.0.0.1', () => {
        // 构造转发给后端的 HTTP 升级请求报文
        targetSocket.write(
            `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n` +
            Object.keys(req.headers).map(key => `${key}: ${req.headers[key]}`).join('\r\n') +
            '\r\n\r\n'
        );
        // 如果有初始数据一并发送
        if (head && head.length > 0) {
            targetSocket.write(head);
        }
        
        // 双向管道传输数据
        socket.pipe(targetSocket);
        targetSocket.pipe(socket);
    });

    targetSocket.on('error', (err) => {
        socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    });

    socket.on('error', () => {
        targetSocket.end();
    });
});

// 3. 启动代理服务
server.listen(PROXY_PORT, '127.0.0.1', () => {
    console.log('=========================================');
    console.log(`✅ 代理服务已启动！`);
    console.log(`🔗 本地访问: http://127.0.0.1:${PROXY_PORT}`);
    console.log(`🎯 转发目标: http://127.0.0.1:${TARGET_PORT}`);
    console.log('=========================================');
});
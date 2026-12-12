默认部署只在宿主机 `127.0.0.1:8080` 提供 HTTP 上游。公网使用时先配置宿主机 Nginx/Caddy 和证书，再通过最终地址 `https://<你的域名>/admin/init` 完成初始化。具体设置项可以参考 [站点配置](/features/config.md)。

首次使用空数据库时，在服务器的 Compose 目录执行：

```bash
sudo docker compose exec zweiblog cat /var/log/init.key
```

将密钥粘贴到向导顶部的“初始化密钥”输入框，再配置管理员和站点。密钥每 30 分钟或重启时更新，过期时重新读取并在当前页面替换即可。创建管理员后密钥失效并删除。已初始化站点升级无需输入密钥。原生部署从配置的日志目录读取 `init.key`。

::: tip

本机测试可访问 `http://localhost:8080/admin/init`。仅当显式启用内置 HTTPS 模式并开放 80/443 后，才由容器内 Caddy 申请证书；详见 [HTTPS](/advanced/https.md)。外部反代配置见 [反代](/reference/reverse-proxy.md)。

:::

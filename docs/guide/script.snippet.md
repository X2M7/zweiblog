管理脚本仅适用于 Linux。生产部署优先使用仓库根目录 README 中的 Docker Compose 步骤。请从 [正式发布页](https://github.com/X2M7/zweiblog/releases/latest) 核对发布版本和提交，下载对应源码并解压。在源码根目录检查脚本后再执行：

```bash
less scripts/zweiblog.sh
sudo bash scripts/zweiblog.sh
```

脚本默认从固定提交下载部署文件，并在替换前核对 SHA-256。自更新只接受正式发布版本。自行指定下载地址时，请独立核验来源和文件内容。

如果菜单显示 `VanBlog`、`github.com/mereithhh/van-blog` 或 `/var/vanblog`，你运行的仍是旧脚本；退出它并重新下载上面的 `zweiblog.sh`。停止旧 VanBlog 后无需立即删除，保留旧数据更便于迁移和回滚。

启动完毕后，请 [完成初始化](./init.md)。

::: tip

1. 脚本默认使用 `/var/zweiblog`，不会处理旧 `/var/vanblog`；不要把两者的数据目录混用。
1. 卸载会永久删除数据库、图片、评论、密钥和证书，必须先完成并验证备份。
1. MongoDB 不应开放到公网。反代只需指向映射的 HTTP 端口，详见 [反代配置](../reference/reverse-proxy.md)。

:::

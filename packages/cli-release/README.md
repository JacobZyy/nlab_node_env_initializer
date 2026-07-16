# @nlab/cli-release

此 workspace 仅承接 Rust binary release staging，不含 JavaScript launcher，也不参与默认 Node build。

```text
artifacts/<Cargo version>/
├── nlab-node-env-init-<platform>.tar.gz
└── nlab-node-env-init-<platform>.tar.gz.sha256
```

在相应 Rust runner 执行根命令 `pnpm release:cli` 生成；随后提交或由制品汇总步骤放入此目录，供无 Rust 的 FE build 消费。

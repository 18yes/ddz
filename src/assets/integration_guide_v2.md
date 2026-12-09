# 《欢乐斗地主 2.0》完整音画特效资产包集成指南
1. 将本压缩包直接解压覆盖至项目根目录（自动落地 `public/assets/` 与 `src/assets/manifest.v2.ts` / `manifest.ts`）。
2. 旧版 1.0 的 131 项路径已 100% 向后兼容，现有代码无需修改即可立刻获得四角色情感语音、三层物理 SFX 与 GPU 安全图集升级。
3. 2.0 新功能可直接调用 `ASSET_MANIFEST_V2.audio.voiceByRole(role, event)`、`ASSET_MANIFEST_V2.vfx.sprites.bomb`、`ASSET_MANIFEST_V2.cards.elderlyAtlasImage` 与 `ASSET_MANIFEST_V2.scenes.qinghua` / `cyber`。

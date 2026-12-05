# BoxHead 原型

使用 Three.js + TypeScript + Vite 制作的 Boxhead 风格生存射击游戏，支持单人和本地双人。

在线试玩：<https://sunzhao521131-collab.github.io/boxhead/>

## 操作

- 玩家 1：WASD 移动转向，空格攻击
- 玩家 2：方向键移动转向，右 Shift 攻击
- 手柄：左摇杆移动、右摇杆瞄准、右扳机攻击；Esc 或手柄开始键暂停
- 子弹击中油桶会爆炸，小心连锁引爆

## 本地开发

```bash
npm install
npm run dev
```

## 构建与测试

```bash
npm test
npm run build
```

## 发布

推送到 `main` 分支后，GitHub Actions 会自动构建 `dist/` 并部署到 GitHub Pages。

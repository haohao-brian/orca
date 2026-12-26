# 自行編譯並安裝這個 fork（macOS Apple Silicon）

用「官方正式版 tag ＋ 我們在 `main` 上的改動（commit `877deb870`）」編出 `Orca.app`。不直接編 `main`：它是還沒發布的程式碼，`package.json` 的版本號（1.4.214）也比正式版舊。

## 1. 第一次要先裝好

| 工具                                                                              | 版本看哪裡                        | 檢查指令          |
| --------------------------------------------------------------------------------- | --------------------------------- | ----------------- |
| Xcode Command Line Tools（`xcode-select --install`，內含 git、python3、codesign） | —                                 | `xcode-select -p` |
| Node 24                                                                           | `package.json` 的 `engines.node`  | `node -v`         |
| Rust（<https://rustup.rs>）                                                       | repo 沒有指定版本，實測用 1.101.0 | `cargo --version` |

pnpm 和 Bun 不用另外裝：編譯腳本用 Node 內附的 corepack 啟用 `package.json` 的 `packageManager` 指定的 pnpm，Bun 由 `pnpm install` 抓。

簽章：鑰匙圈裡有 Apple Development 憑證（在 Xcode 登入 Apple ID 後建立）時會用它簽；沒有就用 ad-hoc 簽章，這時終端機服務會改由主程式直接啟動。git 要先設定好 `user.name` 和 `user.email`（套用改動時會用到）。

## 2. 拉程式碼

第一次：

```bash
git clone --filter=blob:none https://github.com/haohao-brian/orca.git ~/orca-fork
```

以後更新：

```bash
git -C ~/orca-fork pull
```

`upstream`（`stablyai/orca`）、正式版 tag 和套用改動由下一步的腳本處理。

## 3. 編譯和簽章

```bash
bash ~/orca-fork/config/fork-build/build.sh v1.4.322
```

要換正式版，把 `v1.4.322` 換成 <https://github.com/stablyai/orca/releases> 上的 tag。完成後的 App 在 `~/orca-fork-build/dist/mac-arm64/Orca.app`。過程需要網路，會下載約 340 MB 的官方安裝檔。

腳本做的事：

1. 加 `upstream`、抓 tag，在 `~/orca-fork-build` 開一個 worktree，套上我們的改動：有 `config/fork-build/patches/<tag>.patch` 就用 `git am` 套它，否則 `cherry-pick` `877deb870`。`v1.4.322` 直接 `cherry-pick` 會在 `src/cli/specs/bot.ts` 衝突，所以附了 patch。
2. 安裝相依套件並編譯。
3. 放入 `orcad-template`（部署 `orcad` 到 SSH 遠端主機要用）。它需要各平台分別編譯，一台 Mac 編不出來，所以取自同版本的官方版；因此遠端主機上跑的是官方版的 `orcad`，不含我們的改動。
4. 本機簽章（`config/fork-build/sign.sh`）。

編譯過程中 repo 的 `build:cli` 會建 `/usr/local/bin/orca-dev`，腳本結束時會移除這次建的那個。
新的 tag 如果套不上，腳本會停下來。不要硬解：繼續用舊版，等有人把改動移到那個版本並測過（放進 `patches/`）。
如果 `877deb870` 找不到（`main` 重新整理過），用 `git -C ~/orca-fork log origin/main --oneline --grep 'owner opt in'` 找新的編號，改 `build.sh` 裡的 `COMMIT`。

## 4. 安裝

先結束 Orca（`Cmd+Q`），然後在 macOS 內建的「終端機」App 執行（不要用 Orca 裡面的終端機）：

```bash
[ -d /Applications/Orca.app ] && mv /Applications/Orca.app "/Applications/Orca-old-$(date +%Y%m%d-%H%M).app"
ditto ~/orca-fork-build/dist/mac-arm64/Orca.app /Applications/Orca.app
ln -sfn /Applications/Orca.app/Contents/Resources/bin/orca /usr/local/bin/orca
mkdir -p ~/.orca && touch ~/.orca/allow-cli-bot-create
open /Applications/Orca.app
```

- `ln` 回報權限不足時，在前面加 `sudo`。
- 第一次打開，macOS 可能重新詢問鑰匙圈和其他權限。
- 聊天、bot 和設定在 `~/Library/Application Support/orca` 和 `~/.orca`，不要刪。
- 確認新的能用之後，再刪 `/Applications/Orca-old-*.app`。
- `~/.orca/allow-cli-bot-create` 同時管「用 CLI 建 bot」、`orca bot group add`、`orca bot group remove`（把成員移出群組）和 `orca bot group set --replies`（改「回覆：」設定）；刪掉它就全部關閉。

`orca host connect --host ssh:<target-id>`（id 用 `orca host list` 查）會呼叫和設定畫面相同的連線，並接著跑未完成的伺服器安裝；等到有結果才結束，沒連上時結束代碼不是 0。

## 5. 裝好後確認

```bash
plutil -extract CFBundleShortVersionString raw /Applications/Orca.app/Contents/Info.plist
codesign --verify --deep --strict /Applications/Orca.app && echo 簽章通過
orca bot group list
```

## 6. 自動更新

以下是讀 `src/main/updater` 和 `electron-updater` 原始碼的結論，**沒有實測**。

- 自編版沒有 `Contents/Resources/app-update.yml`，但程式在執行時自己設定更新來源（`stablyai/orca` 的 GitHub releases），所以仍會檢查更新，按「檢查更新」也查得到官方新版。預設模式只通知。
- 下載更新時 `electron-updater` 會讀 `app-update.yml`，檔案不存在，下載應該會失敗。也就是應該不會自己換成官方版。

看到更新通知不要按；要升版就照第 2、3、4 步重編。

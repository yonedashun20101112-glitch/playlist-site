# DailySoundLog Spotify移行記録

## 調査結果

- DSL本体は `index.html` の単一ページ構成で、2025年度・2026年度のGoogle Sheets CSVをDataBankとして読み込む。
- 現行CSVは曲名、アーティスト、登録日、終了日、期間、画像、単一の楽曲リンクを位置ベースで読む。
- 集計上の同一曲判定は、正規化した「曲名 + アーティスト」。サービス変更では登録履歴を追加しないため、ランキングと期間は継続する。
- Apple Music依存は、曲ポップアップの作品情報照合と、クロニカルストリームの日付プレイリスト作成に集中していた。
- 楽曲登録はGoogle Apps ScriptへGET送信する。Apps Script本体はこのリポジトリにないため、DataBankの列追加・永続化は別途Apps Script側の対応が必要。
- カレンダーとカラオケは過去コードが残っているが、現在の運用方針によりUIから撤去済み。今回の移行では再有効化していない。

## 実装した構造

`streaming-services.js` がサービス固有情報を既存トラックへ重ねる。既存の登録日、終了日、期間、並び、集計キーは変更しない。

```text
DSL曲
├─ dslTrackId
├─ title / artist
├─ album / durationMs / isrc
└─ streaming
   ├─ spotifyTrackId / spotifyUrl
   ├─ appleMusicId / appleMusicUrl
   └─ otherUrl
```

リンクの優先順位は `Spotify → Apple Music → その他 → 未登録`。

同名曲の継続性を守るため、従来どおり曲名とアーティストを基本キーとする。ライブ版、リマスター版、別録音はSpotifyの正式タイトルに版表記がある場合は別曲となる。全く同じ曲名・アーティストでISRCだけが違う版を完全分離する処理は、既存ランキングへの影響が大きいため未実施。

## DataBankの追加列

既存のA〜M列は変更しない。Apps ScriptとGoogle Sheetsを拡張する場合は末尾へ次の列を追加する。

| 列 | 項目 |
|---|---|
| N | DSL Track ID |
| O | Spotify Track ID |
| P | Spotify URL |
| Q | Apple Music ID |
| R | Apple Music URL |
| S | ISRC |
| T | Album |
| U | Duration MS |

フロントエンドは追加列がなくても動作する。追加列がある場合は自動的に読み込み、登録時にも同名パラメータをApps Scriptへ送る。移行処理は既存列を上書きせず、同じ行のサービス情報を更新する方式にする。

## Spotify対応

- Spotify楽曲URLからTrack IDを抽出。
- 認証前はSpotify URLからTrack IDを取得。
- Spotify接続後は公式Web APIから曲名、アーティスト、アルバム、再生時間、画像、Track ID、URL、ISRCを取得。
- 曲ポップアップではSpotifyを主ボタンにし、Apple Musicリンクも残す。
- クロニカルストリームの日付プレイリストをSpotifyの非公開プレイリストとして作成。
- Spotify OAuthはClient Secret不要のAuthorization Code with PKCEを使用。
- Access Tokenはセッション、Refresh TokenとClient IDは端末のlocalStorageへ保存。公開ソースには機密情報を置かない。
- 2026年度の移行元、移行先、正式移行日を設定画面で管理。正式移行日は未確定のまま保存可能。

## 利用者側の設定

1. Spotify Developer Dashboardでアプリを作成する。
2. Redirect URIへ公開URLのルートを登録する。
   `https://yonedashun20101112-glitch.github.io/playlist-site/`
3. DSLのクロニカルストリーム下部にある設定ボタンを開く。
4. Client IDと正式移行日を保存する。Client Secretは入力しない。
5. 「Spotifyに接続」から自分のSpotifyアカウントを許可する。

Developer Modeや利用者数、利用可能APIにはSpotify側の制限がある。429応答時は再試行せず、時間を空ける。

## 段階導入

今回実装:

- Spotify URL登録
- Spotify優先リンク
- 楽曲メタデータ取得
- 日付プレイリスト作成
- Apple Music互換保持
- 移行履歴設定

次段階:

- DataBankのN〜U列をApps Scriptで永続化
- 75分プレイリストとSpotifyプレイリストの差分表示
- Playlist Snapshot IDを使った追加・削除検知
- 最近再生した曲の取り込み
- 同期結果と再生履歴を使った統計

Spotify Web APIに変更通知のWebhookはないため、追加・削除検知は利用者操作時または一定間隔の比較で実装する。自動同期を導入する場合も、DSLの登録日・終了日をSpotify側の変更だけで自動上書きしない。

## 復旧

- 作業前状態はGitHubの `backup/pre-spotify-migration-20261129` ブランチに保存。
- Spotify設定だけを解除する場合は、DSLのSpotify設定画面から再認証せず、ブラウザのサイトデータにある `dslStreamingConfigV1`、`dslSpotifyRefreshToken`、`dslStreamingMetadataV1` を削除する。
- コードを戻す場合はバックアップブランチとの差分を確認し、`streaming-services.js`、`streaming-services.css` と `index.html` の読込2行を対象にする。
- DataBankの既存A〜M列は今回のコードでは変更しないため、Spotify移行前データはそのまま残る。

## 公式仕様

- [Authorization](https://developer.spotify.com/documentation/web-api/concepts/authorization)
- [Authorization Code with PKCE](https://developer.spotify.com/documentation/web-api/tutorials/code-pkce-flow)
- [Get Track](https://developer.spotify.com/documentation/web-api/reference/get-track)
- [Get Playlist](https://developer.spotify.com/documentation/web-api/reference/get-playlist)
- [Add Items to Playlist](https://developer.spotify.com/documentation/web-api/reference/add-items-to-playlist)
- [Remove Playlist Items](https://developer.spotify.com/documentation/web-api/reference/remove-tracks-playlist)
- [Recently Played Tracks](https://developer.spotify.com/documentation/web-api/reference/get-recently-played)
- [Rate Limits](https://developer.spotify.com/documentation/web-api/concepts/rate-limits)
- [Quota Modes](https://developer.spotify.com/documentation/web-api/concepts/quota-modes)

# DailySoundLog Spotify移行記録

## 調査結果

- DSL本体は `index.html` の単一ページ構成で、2025年度・2026年度のGoogle Sheets CSVをDataBankとして読み込む。
- 現行CSVは曲名、アーティスト、登録日、終了日、期間、画像、単一の楽曲リンクを位置ベースで読む。
- 集計上の同一曲判定は、正規化した「曲名 + アーティスト」。サービス変更では登録履歴を追加しないため、ランキングと期間は継続する。
- Apple Music依存は、曲ポップアップの作品情報照合と、クロニカルストリームの日付プレイリスト作成に集中していた。
- 楽曲登録はGoogle Apps Scriptへ管理者用POSTで送信する。Apps Script修正版はローカルの `apps-script` に置き、公開リポジトリから除外する。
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

通常表示のリンクはSpotifyを標準とする。Spotifyリンクが未確定の過去曲だけ、移行完了まで旧楽曲リンクをフォールバック表示する。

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

Apps Script修正版はローカルの `apps-script/Code.gs` に配置し、`.gitignore` の `/apps-script/` で公開リポジトリから除外する。修正版では新規行のN〜U保存、複数曲の終了、既存曲への個別 `updateStreaming`、全21列の `getData` に対応する。終了操作はH列だけを書き換え、N〜Uには触れない。

### Google Sheetsの準備

シート名と変更範囲は次の2か所だけ。

- `週間楽曲2025!N2:U2`
- `週間楽曲2026!N2:U2`

Apps Scriptエディタから `prepareSpotifyColumns()` を一度だけ実行すると、空欄であることを確認してから次の見出しを設定する。

```text
DSL Track ID | Spotify Track ID | Spotify URL | Apple Music ID
Apple Music URL | ISRC | Album | Duration MS
```

N2:U2に別の値が一つでもある場合は、関数は書き込まず停止する。既存行のN4:Uは一括更新しない。3行目のサンプル、A〜M、登録日、終了日、期間には触れない。

### Apps Scriptの更新

1. Google Sheetsを複製するか、変更前のApps ScriptデプロイIDを控える。
2. Apps Scriptの既存コードをローカル `apps-script/Code.gs` の内容へ置き換える。
3. `prepareSpotifyColumns()` をエディタから実行する。
4. `週間楽曲2025` と `週間楽曲2026` のN2:U2だけに見出しが入ったことを確認する。
5. 「デプロイを管理」から既存Webアプリを編集し、「新しいバージョン」でデプロイする。
6. DSLからテスト曲を1件登録し、同じ行のA/B/G/L/MとN〜Uを確認する。

Webアプリの実行ユーザー、アクセス権、URLは既存デプロイの設定を維持する。Spotify Client SecretやAccess TokenをApps Script、Google Sheets、公開リポジトリへ保存しない。更新処理はPOSTに限定し、Script Propertiesに保存した管理トークンのSHA-256ハッシュを照合する。GETは公開用データ取得だけを許可する。

## Spotify対応

- Spotify楽曲URLからTrack IDを抽出。
- 認証前はSpotify URLからTrack IDを取得。
- Spotify接続後は公式Web APIから曲名、アーティスト、アルバム、再生時間、画像、Track ID、URL、ISRCを取得。
- 曲ポップアップではSpotifyだけを標準ボタンとして表示する。Spotify未確定の過去曲のみ旧リンクを表示する。
- クロニカルストリームの日付プレイリストをSpotifyの非公開プレイリストとして作成。
- Spotify OAuthはClient Secret不要のAuthorization Code with PKCEを使用。
- Access Tokenはセッション、Refresh TokenとClient IDは管理者端末のブラウザ保存領域へ保存する。公開ソースには機密情報を置かない。
- 通常画面から移行状況、Client ID、接続設定、楽曲登録、一括移行操作を撤去する。管理機能は公開URLへ `?admin=1` を付けた管理表示へ集約する。
- 公開データAPIは週間楽曲のA〜Uだけを返し、Q・Rの旧サービス固有列を空欄化する。スケジュールとアニメの各シートは返さない。

## Spotifyリンク移行プレビュー

管理表示の「移行プレビュー」は `週間楽曲2025` と `週間楽曲2026` の登録終了済みを含む全行を対象にし、同じ曲名・アーティストは一度だけSpotify Search APIへ問い合わせる。

2026年11月30日の読み取り専用調査では、有効データは2025年度174行、2026年度244行の合計418行、曲名・アーティスト単位で380曲だった。Apple Musicリンクを持つ対象は376行・342曲で、SpotifyリンクとS〜Uの補助情報はまだ0件だった。このため、実API照合前の成功・要確認・未発見件数は未確定である。

照合順序と判定は次のとおり。

1. ISRCがある場合は `isrc:` 検索を優先する。
2. ISRCがない場合は曲名・アーティストで検索する。
3. 曲名、アーティスト、アルバム、再生時間、ライブ・リマスター・カバー・TVサイズ・インスト等の版表記を採点する。
4. ISRC一致、または補助情報まで十分に一致し次点候補との差がある場合だけ「確定」とする。
5. 候補はあるが精度が不足する場合は「要確認」、候補がない場合は「未発見」とする。

処理位置と結果はブラウザに保存するため中断後に再開できる。429応答ではSpotifyの `Retry-After` を待ち、再度制限された場合は停止する。既存Spotify URLはスキップし、プレビュー結果は旧リンクを含む復旧用JSONとして出力できる。プレビューからGoogle Sheetsへの書き込みは行わない。

## 利用者側の設定

1. Spotify Developer Dashboardでアプリを作成する。
2. Redirect URIへ公開URLのルートを登録する。
   `https://yonedashun20101112-glitch.github.io/playlist-site/`
3. Apps Scriptエディタで `generateAdminToken()` を1回実行し、実行ログに一度だけ表示される管理トークンを控える。
4. Apps Scriptを新しいバージョンとしてデプロイする。
5. DSL公開URLへ `?admin=1` を付けて管理表示を開く。
6. 「認証設定」でClient IDと管理トークンを入力する。Client Secretは入力しない。
7. 「Spotifyに接続」から自分のSpotifyアカウントを許可する。

Developer Modeや利用者数、利用可能APIにはSpotify側の制限がある。管理表示以外ではSpotify認証を要求しない。

### iPhone Safari

- Spotify Developer DashboardのRedirect URIは `https://yonedashun20101112-glitch.github.io/playlist-site/` を末尾スラッシュまで完全一致で登録する。
- WindowsとiPhoneはブラウザ保存領域を共有しない。Windowsの管理画面にある「Client ID設定を共有」で、Client IDだけを含む管理URLをiPhoneへ送れる。管理トークンやアクセストークンは含まれない。
- iPhoneでは受け取ったURLをSafariで開き、管理トークンを別途入力してからSpotifyへ接続する。
- PKCEのverifier、state、復帰予定操作はOAuth往復中だけlocalStorageへ保存し、認証完了または失敗時に削除する。Spotifyアプリへ切り替わっても同じSafari領域から復帰できる。
- Spotifyからの復帰先はクエリなしの公開ルートで固定し、トークン交換後に管理URLへ戻す。これによりSpotifyへ登録するRedirect URIは1件でよい。
- Access TokenはsessionStorage、Refresh TokenはlocalStorageに保存する。再読み込み時はRefresh TokenからAccess Tokenを更新する。認証情報をGoogle Sheets、Apps Script、GitHubへ送信しない。
- ホーム画面へ追加したWebアプリはSafariと保存領域が分離されるため、Spotify接続はSafariで行う。Safariのプライベートブラウズでは認証状態を永続化できない。
- 管理画面の「接続状態を確認」でSpotifyの `/me` を呼び、期限切れ、再認証、ネットワークエラーを確認できる。

## 段階導入

今回実装:

- Spotify URL登録
- Spotify優先リンク
- 楽曲メタデータ取得
- 日付プレイリスト作成
- 未確定曲の旧リンク互換
- 移行プレビュー、進捗保存、手動候補確定、結果JSON出力
- 更新APIの管理トークン認証

次段階:

- 75分プレイリストとSpotifyプレイリストの差分表示
- Playlist Snapshot IDを使った追加・削除検知
- 最近再生した曲の取り込み
- 同期結果と再生履歴を使った統計

Spotify Web APIに変更通知のWebhookはないため、追加・削除検知は利用者操作時または一定間隔の比較で実装する。自動同期を導入する場合も、DSLの登録日・終了日をSpotify側の変更だけで自動上書きしない。

## 復旧

- 作業前状態はGitHubの `backup/pre-spotify-migration-20261129` ブランチに保存。
- Apps Scriptを戻す場合は「デプロイを管理」で直前のバージョンへ戻す。追加済みN〜Uは旧コードから参照されないため、削除せず残してよい。
- Spotify設定だけを解除する場合は、ブラウザのサイトデータにある `dslStreamingConfigV1`、`dslSpotifyRefreshToken`、`dslStreamingMetadataV1`、`dslSpotifyMigrationPreviewV1` を削除する。管理トークンはタブを閉じると消える。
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

(function (m) {
  m.ja = {
    "set.layout.chooseSkills": "スキルを選ぶ（{n}）",
    "set.layout.terminals": "ターミナルとログ",
    "set.layout.health": "状態と速度",
    "set.layout.crash": "クラッシュ後",
    "set.layout.reports": "レポートと警告",
    "set.layout.other": "その他の項目",
    "set.layout.atOnce": "同時に実行する数",
    "set.layout.machines": "ほかのマシン",
    "set.layout.today": "今日",
    "set.layout.holdBack": "実行を待たせる条件",
    "set.layout.order": "順番と優先度",
    "set.layout.timeLimits": "制限時間",
    "set.layout.runtimes": "ランタイム",
    "set.layout.howMany": "数",
    "set.layout.changes": "確認なしで変更できるもの",
    "set.layout.skills": "スキルとペルソナ",
    "set.layout.github": "GitHub",
    "set.layout.signIn": "サインインとほかのインストール",
    "set.layout.fresh": "新しい会話",
    "set.layout.restarts": "再起動",
    "set.layout.timing": "時間と上限",
    "setc.updates": "アップデート",
    "setc.updates.d": "Den がいつ自分を更新するか。",
    "setc.tests": "テスト",
    "setc.tests.d": "エージェントのテストをどこで、いつ実行するか。",
    "setc.github": "GitHub",
    "setc.github.d": "Den がエージェントのために GitHub を監視する方法。",
    "busy.undoW": "元に戻しています…",
    "busy.undoS": "元に戻しました。",
    "busy.undoF": "元に戻せませんでした。",
    "busy.unlinkW": "{project} の連携を解除しています…",
    "busy.unlinkS": "{project} の連携を解除しました。",
    "busy.unlinkF": "{project} の連携を解除できませんでした。",
    "hubp.unlinked": "{project} を Hub プロジェクト「{hub}」から解除しました。",
    "gate.priorityOffDone": "リリース優先をオフにしました。",
    "dlg.autoOffDone": "{repo} の自動起動をオフにしました。",
    "dlg.autoOffDeps":
      "{list} の必須の依存先です。オフの間、そのプロジェクトの起動が失敗することがあります。",
    "dlg.autoFail": "{repo} の自動起動を変更できませんでした。",
    "pmode.changed": "プロジェクトのモードを変更しました。",
    "acct.moved": "順序を変更しました。",
    "g.pinned": "ピン留め",
    "g.develop": "開発",
    "g.verify": "検証",
    "g.ship": "デプロイ",
    "n.workspaces": "プロジェクト",
    "n.graph": "グラフ",
    "n.services": "サービス",
    "n.logs": "ログ",
    "n.tests": "テスト",
    "n.verify": "チェック",
    "v.ov_t": "リリースできる？",
    "v.ov_s": "環境ごとに、ひとつの答えを分かりやすく。",
    "v.loading": "最新の結果を読み込み中…",
    "v.env_local": "ローカル",
    "v.env_staging": "ステージング",
    "v.env_prod": "本番",
    "v.v_notready": "準備ができていません",
    "v.v_ready": "準備OK",
    "v.v_nothing": "何も実行されていません",
    "v.v_notrun": "未実行",
    "v.v_partly": "問題なさそう（一部のみ確認）",
    "v.v_none": "チェックはまだありません",
    "v.a_fail1": "{e}は準備ができていません：{m} が失敗しました。",
    "v.a_failn": "{e}は準備ができていません：{n} 件のチェックが失敗しました。",
    "v.a_blockedonly":
      "{e}は準備ができていません：{n} 件のチェックを実行できませんでした。",
    "v.a_waiting": "ほかに {n} 件のチェックがこれを待っています。",
    "v.a_nonehere":
      "{e}で実行するチェックはまだないため、何も実行されていません。合格ではありません。",
    "v.a_nothingran":
      "直近の実行では{e}で何も実行されませんでした。合格ではありません。",
    "v.a_notrun": "{e}はまだチェックされていません。",
    "v.a_partly":
      "{e}は今のところ問題なさそうです：{n} 件中 {p} 件が合格。残りはまだ実行されていません。",
    "v.a_ready": "{e}は準備OKです：{n} 件すべてのチェックに合格しました。",
    "v.m_agent": "{a}（エージェント）が開始。",
    "v.m_person": "人が開始。",
    "v.m_allowed": "人が許可。",
    "v.m_allowed_den": "Den が許可。",
    "v.m_commit": "コミット {c}。",
    "v.m_when": "終了：{t}。",
    "v.b_why": "理由を見る",
    "v.b_report": "レポートを開く",
    "v.back": "答えに戻る",
    "v.ac_n": "すべてのチェック（{n}）",
    "v.ac_mod": "チェック",
    "v.ac_kind": "種類",
    "v.dep_on": "先に {l} の合格が必要",
    "v.k_smoke": "スモーク",
    "v.k_synthetic": "シンセティック",
    "v.k_security": "セキュリティ",
    "v.k_performance": "速度",
    "v.k_integration": "結合",
    "v.s_passed": "合格",
    "v.s_failed": "失敗",
    "v.s_blocked": "ブロック",
    "v.s_error": "エラー",
    "v.s_none": "未実行",
    "v.s_off": "ここでは実行しない",
    "v.fd_t": "アクティビティ",
    "v.fd_none": "まだ実行はありません。",
    "v.actor_agent": "エージェント",
    "v.actor_person": "人",
    "v.actor_den": "Den",
    "v.who_person": "人",
    "v.fd_asked": "{e}で {n} 件のチェックの実行を依頼しました。",
    "v.fd_allowed": "{e}での実行を許可しました。",
    "v.fd_finished": "{e}での実行が終了：{v}。",
    "v.why_t": "そう判断した理由",
    "v.why_fail": "{m} が失敗：「{x}」。",
    "v.why_failq": "{m} が失敗しました。",
    "v.why_err": "{m} を実行できませんでした：「{x}」。",
    "v.why_errq": "{m} を実行できませんでした。",
    "v.why_wait":
      "これらは {l} レイヤーを待っているため、実行できませんでした：",
    "v.why_wait_smoke":
      "先にスモークチェックが失敗したため、これらは実行できませんでした：",
    "v.why_rest": "ほかはすべて合格：{n} 件のチェック。",
    "v.no_report": "このチェックには開ける出力がありません。",
    "v.em_h": "チェックを追加",
    "v.em_p": "チェックはリポジトリのマニフェストに3行書くだけです：",
    "v.em_where": "次に実行を計画するとき、Den が読み込みます。",
    "v.old_t":
      "以前のテストの種類は、廃止されるまで「テスト」ページで引き続き実行できます。",
    "v.old_link": "テストを開く",
    "v.err_load": "検証の結果を読み込めませんでした。",
    "v.retry": "もう一度試す",
    "v.sch_link": "スケジュール",
    "v.sch_t": "スケジュール",
    "v.sch_s":
      "自動で実行されるチェック。重いものは指定の時間帯に実行されます。",
    "v.sch_tz":
      "「いつ」と「時間帯」はこの Den のタイムゾーン ({z}) です。重いチェックは一つずつ実行されます。",
    "v.sch_when": "いつ",
    "v.sch_window_h": "時間帯",
    "v.sch_next_h": "次回",
    "v.sch_last_h": "前回",
    "v.sch_hourly": "毎時",
    "v.sch_daily": "毎日 {t}",
    "v.sch_weekly": "{d} {t}",
    "v.sch_d0": "毎週日曜",
    "v.sch_d1": "毎週月曜",
    "v.sch_d2": "毎週火曜",
    "v.sch_d3": "毎週水曜",
    "v.sch_d4": "毎週木曜",
    "v.sch_d5": "毎週金曜",
    "v.sch_d6": "毎週土曜",
    "v.sch_any": "いつでも",
    "v.sch_night": "夜間 (22:00〜06:00)",
    "v.sch_span": "{a}〜{b}",
    "v.sch_st_allowed": "許可済み",
    "v.sch_st_free": "許可は不要",
    "v.sch_st_expiring": "許可の期限が近い",
    "v.sch_st_paused": "一時停止中",
    "v.sch_free_code": "コードを読むだけなので、許可は不要です。",
    "v.sch_free_local": "ローカルで実行するので、許可は不要です。",
    "v.sch_needs": "実行する前に許可が必要です。",
    "v.sch_needs_h":
      "誰かがこのスケジュールを許可するまで、何も実行されません。",
    "v.sch_lapsed": "{t} の許可は、計画が変わったときに失効しました。",
    "v.sch_expired": "許可は {t} に期限切れになりました。",
    "v.sch_allow_until": "{t} まで許可済み。",
    "v.sch_changed":
      "計画が変わったため、このスケジュールには新しい許可が必要です。",
    "v.sch_expiring":
      "許可は {t} に切れます。切れると、誰かが再び許可するまでこのスケジュールは止まります。",
    "v.sch_code": "コード",
    "v.sch_ro": "読み取り専用",
    "v.sch_ro_h":
      "本番では読み取り専用です: GET、HEAD、OPTIONS と、リポジトリの write_allow で許可された書き込みだけです。",
    "v.sch_never": "未実行",
    "v.sch_ask": "このスケジュールを許可",
    "v.sch_ask_t": "{e} のスケジュール「{s}」を許可しますか?",
    "v.sch_ask_h":
      "一度の許可で、計画が変わるか {t} に期限が切れるまで、この計画のすべての実行に有効です。",
    "v.sch_does": "各実行の内容",
    "v.sch_mk_enforced": "Den が保証",
    "v.sch_mk_declared": "読み取り専用と宣言",
    "v.sch_mk_code": "コードを読むだけ",
    "v.sch_touch_writes": "書き込む",
    "v.sch_touch_reads": "読むだけ",
    "v.sch_mk_service": "サービスが宣言",
    "v.sch_decline": "断る",
    "v.sch_decline_h":
      "断ると、スケジュールは一時停止のままです。誰かが許可するまで何も実行されません。",
    "v.sch_revoke": "許可を取り消す",
    "v.sch_revoked":
      "許可を取り消しました。スケジュールは新しい許可を待ちます。",
    "v.sch_run": "今すぐ実行",
    "v.sch_runs": "実行を見る",
    "v.sch_ch_h": "変わった点",
    "v.sch_ch_added": "{m} がスケジュールに加わりました",
    "v.sch_ch_removed": "{m} がスケジュールから外れました",
    "v.sch_ch_cmd": "{m}: コマンドが変わりました",
    "v.sch_ch_writes": "{m} が書き込むようになりました",
    "v.sch_ch_window": "時間帯が変わりました",
    "v.sch_ch_cron": "実行時刻が変わりました",
    "v.sch_missed_h": "一時停止中に見送った実行",
    "v.sch_sk_allow": "許可が必要",
    "v.sch_sk_changed": "新しい許可が必要",
    "v.sch_sk_expired": "許可が期限切れ",
    "v.sch_sk_window": "先に時間帯が終わった",
    "v.sch_sk_busy": "別の実行中だった",
    "v.sch_sk_cmdoff": "ここではコマンドがオフ",
    "v.sch_sk_prodoff": "ここでは本番のスケジュールはオフ",
    "v.sch_sk_often": "本番には実行間隔が短すぎる",
    "v.sch_sk_host": "本番で許可されていないホストに接続する",
    "v.sch_lim_prod_off":
      "ここでは本番でスケジュールは実行されません。オンにするには、Den の verify: ブロックにこれを書きます:",
    "v.sch_lim_often":
      "本番での実行間隔が Den の許可より短いです。間隔を広げるか、Den の verify: ブロックで最短間隔を設定します:",
    "v.sch_lim_host":
      "本番の実行はこれらのホストに接続できません。verify.schedule.production.hosts に追加するか、チェック先を変えます:",
    "v.sch_sk_unclear": "Den がコマンドをたどれなかった",
    "v.sch_lim_off":
      "ここでは共有環境のコマンドは自動で実行されません。オンにするには、Den の verify: ブロックにこれを書きます:",
    "v.sch_lim_unclear":
      "Den はこのコマンドをたどれないため、自動では実行できません:",
    "v.sch_empty":
      "まだスケジュールはありません。モジュールに {c} を追加すると自動で実行されます。",
    "v.sch_empty_h":
      "staging や本番のスケジュールは、一度だけ許可を求めます。コードのみとローカルのスケジュールは許可なしで実行されます。",
    "v.sch_how":
      "スケジュールはリポジトリの {b} ブロックの {a} から来ます。追加・変更・削除はリポジトリを変更してください。",
    "v.sch_started": "開始しました。結果はベルに届きます。",
    "v.sch_allowed": "許可しました。次の時刻に実行されます。",
    "v.sch_declined": "断りました。スケジュールは一時停止のままです。",
    "v.sch_err": "うまくいきませんでした: {e}",
    "v.m_ran": "{a}〜{b}に実行。",
    "v.m_runner": "外部ランナーから。",
    "v.i_nothing":
      "{t} は {e} で実行されましたが、項目は一つも実行されませんでした。合格ではありません。",
    "v.i_fail": "{e} の {t} は失敗: {a}、{b}、{c}。",
    "v.i_pass": "{e} の {t} は合格: {a}、{b}、{c}。",
    "v.i_np": "{n} 項目が合格",
    "v.i_nm": "{n} 項目は人の操作が必要",
    "v.i_nf": "{n} 項目が失敗",
    "v.i_from": "インポートした結果です。",
    "v.i_cfg": "インポートした結果は無効です: {e}",
    "v.i_b_failed": "失敗",
    "v.i_b_passed": "合格",
    "v.i_nchecks": "チェック {n} 件",
    "v.i_nclauses": "項目 {n} 件",
    "v.i_sizes": "{a}、{b}。",
    "v.n_passed": "合格",
    "v.n_failed": "失敗",
    "v.n_needs": "あなたの番",
    "v.n_cantrun": "実行できず",
    "v.i_failed_h": "失敗 ({n})",
    "v.i_cantrun_h": "実行できず ({n})",
    "v.i_needs_h": "あなたの番 ({n})",
    "v.i_needs_p":
      "チェックは人の判断を代わりに行いません。これらは {e} であなたが試してください。",
    "v.i_issue": "issue {n}",
    "v.i_checks_h": "このタグのチェック",
    "v.i_chk": "{n} 項目中 {p} 項目が合格",
    "v.i_chk_needs": "、{n} 項目があなたの番",
    "v.i_on": "({t})",
    "v.i_allran": "ここの項目はすべて合格しました。",
    "v.c_passed": "合格",
    "v.c_failed": "失敗",
    "v.c_error": "エラー",
    "v.c_needs": "あなたの番",
    "v.c_cantrun": "実行できず",
    "v.ct_result": "結果",
    "v.ct_clause": "項目",
    "v.ct_note": "メモ",
    "v.ct_time": "時間",
    "v.t_ms": "{n} ms",
    "v.t_s": "{n} 秒",
    "v.who_runner": "外部ランナー",
    "v.actor_runner": "外部ランナー",
    "v.fd_imported": "{e} の {t} の結果を送りました。",
    "n.environments": "環境",
    "n.releases": "リリース",
    "n.edge": "エッジ",
    "n.settings": "設定",
    "fb.rail": "問題を報告",
    "fb.tip": "問題を報告 (⌘⇧F)",
    "fb.word": "報告",
    "fb.palette": "問題を報告",
    "fb.title": "問題を報告",
    "fb.sub":
      "困っていること、__DEN_TITLE__ にしてほしいことを教えてください。あなた名義の GitHub の issue になります。",
    "fb.step1": "1 書く",
    "fb.step2": "2 含める",
    "fb.step3": "3 確認して送る",
    "fb.stepOf": "{i}/{n}",
    "fb.kind": "種類",
    "fb.k.bug": "不具合",
    "fb.k.idea": "アイデア",
    "fb.k.question": "質問",
    "fb.titleL": "タイトル",
    "fb.desc": "何が起きましたか。どうなってほしかったですか。",
    "fb.shot": "このページのスクリーンショット",
    "fb.ncap":
      "このページは撮影できませんでした。スクリーンショットなしで送れます。",
    "fb.shotNote":
      "開いているダイアログやドロワーも入ります。ドラッグして、見せたくない部分を黒く塗れます。",
    "fb.nos": "スクリーンショットを含めない",
    "fb.undo": "元に戻す",
    "fb.masks": "{n} か所を非表示",
    "fb.kbdMask": "大きさと位置でマスク",
    "fb.mx": "左 %",
    "fb.my": "上 %",
    "fb.mw": "幅 %",
    "fb.mh": "高さ %",
    "fb.addMask": "範囲を追加",
    "fb.maskAll": "スクリーンショット全体をマスク",
    "fb.rmMask": "削除",
    "fb.area": "左から {x}%、上から {y}%、{w}% × {h}%",
    "fb.revShot": "マスク後のスクリーンショット({n} か所を非表示)",
    "fb.mine": "自分の報告",
    "fb.myS":
      "GitHub からそのまま表示します。GitHub にサインインしている間は使えます。",
    "fb.tabMine": "自分の",
    "fb.tabDraft": "エージェントの下書き ({n})",
    "fb.r3": "下書き: あとで仕上げる",
    "fb.r3s": "このコンピューターに保存 · 未送信",
    "fb.openL": "GitHub で開く",
    "fb.cont": "続ける",
    "fb.myE": "まだ報告はありません。どのページでも「報告」を押すと送れます。",
    "fb.myOpen": "オープン",
    "fb.myClosed": "クローズ",
    "fb.myLast": "最新の返信:「{text}」 {when}",
    "fb.myNone": "まだ返信はありません",
    "fb.myNew": "新しい返信",
    "fb.myNoGh":
      "ここに報告を表示するには GitHub にサインインしてください。下書きはどちらでも表示されます。",
    "fb.myBy": "{agent} から · {when}",
    "fb.myAgE": "エージェントの下書きはありません。",
    "fb.myLoading": "読み込み中…",
    "fb.untitled": "(タイトルなし)",
    "fb.next": "次へ: 含める",
    "fb.back": "戻る",
    "fb.send": "GitHub の issue として送る",
    "fb.later": "あとで仕上げる",
    "fb.cancel": "キャンセル",
    "fb.dest": "送り先",
    "fb.pub": "公開リポジトリ",
    "fb.pubW":
      "スクリーンショットとテキストは誰でも見られます。見せたくない部分は隠してください。",
    "fb.incH": "報告に添えるもの",
    "fb.incN":
      "各項目に、__DEN_TITLE__ がどう使うかを書いています。秘密、トークン、メール、IP アドレス、ストアの参照は、チェックに関係なく常に取り除かれます。",
    "fb.all": "すべて含める",
    "fb.none": "何も含めない",
    "fb.remember": "選択を覚えておく",
    "fb.redact":
      "名前(会社、プロジェクト、リポジトリ、サービス)を <org-1>、<repo-1> … に置き換える",
    "fb.dgi": "__DEN_TITLE__ はこれをこう使います",
    "fb.sec.Den": "__DEN_TITLE__",
    "fb.sec.Browser": "ブラウザ",
    "fb.sec.Machine": "マシン",
    "fb.sec.Page": "ページ",
    "fb.use.Den": "どのバージョンかを見て、原因になった変更を探します。",
    "fb.use.Browser": "ブラウザと画面の大きさを見て、同じ状態を再現します。",
    "fb.use.Machine": "動いているシステムです。誰か、どこかは含みません。",
    "fb.use.Page": "どのページとダイアログが開いていたか。",
    "fb.revH": "確認: 投稿される内容そのままです",
    "fb.siH": "送るには GitHub にサインインしてください",
    "fb.siB":
      "報告はあなた名義で作られるので、GitHub の返信があなたに届きます。__DEN_TITLE__ がコードを表示するので、github.com/login/device で入力してください。これは __DEN_TITLE__ 自身のサインインではありません。",
    "fb.noApp":
      "送るには GitHub が必要です。「あとで仕上げる」で保存するか、GitHub のタブで作成してください。",
    "fb.open": "github.com/login/device を開く",
    "fb.codeL": "あなたのコード",
    "fb.waiting": "GitHub での承認を待っています…",
    "fb.siAlt": "または、報告を入力済みの GitHub の新しいタブを開きます。",
    "fb.siAltLink": "入力済みの GitHub タブを開く",
    "fb.expired":
      "承認される前にコードの期限が切れました。何も送っていません。",
    "fb.denied": "GitHub のサインインが取り消されました。何も送っていません。",
    "fb.dupH": "同じタイトルの報告がすでに開いています",
    "fb.dupB":
      "「{title}」はすでに開いています。2つ目を作る代わりに、そこに内容を追加しますか。",
    "fb.addTo": "既存の報告に追加",
    "fb.fileNew": "新しい報告を作る",
    "fb.sentH": "報告を送りました",
    "fb.sentB": "報告は GitHub の issue になりました:「{title}」。",
    "fb.addedB": "開いている報告に内容を追加しました。",
    "fb.openIssue": "issue を開く",
    "fb.done": "完了",
    "fb.limH": "この1時間に {n} 件の報告を送りました",
    "fb.limB":
      "{min} 分後にもう一度お試しください。報告は消えません。「あとで仕上げる」で保存し、そのときに送れます。",
    "fb.latH": "保存しました。何も送っていません。",
    "fb.latB":
      "テキスト、選択、スクリーンショットごと、このコンピューターに保存しました。「問題を報告」の上部かコマンドパレットの「自分の報告」にあります。",
    "fb.failH": "送れませんでした",
    "fb.retry": "もう一度試す",
    "fb.keepH": "書いた内容を残しますか。",
    "fb.keep": "残す(あとで仕上げる)",
    "fb.discard": "破棄",
    "fb.needTitle": "タイトルが必要です。",
    "fb.busyPreview": "プレビューを作成しています…",
    "fb.busySend": "報告を送っています…",
    "fb.busySave": "報告を保存しています…",
    "fb.busyDone": "完了",
    "fb.busyFailed":
      "__DEN_TITLE__ に接続できませんでした。何も送っていません。",
    "k.org": "会社",
    "k.repoOwner": "リポジトリの所有者",
    "k.ws": "プロジェクト",
    "k.env": "環境",
    scope: "スコープ",
    "org.title": "組織: {title}",
    "org.titleId": "組織: {title} ({id})",
    "ws.all": "すべてのアクティブ",
    "ws.hubChip": "Hub: {name}",
    "ws.hubChipCo": "{company} · {name}",
    "ws.hubChipTip": "{company}（{host}）に接続中。このプロジェクト: {name}。",
    "ws.hubAway": "別の Hub",
    "ws.hubAwayTip":
      "このプロジェクトのリンクは別の Hub を指しているため、ここでは無効です。プロジェクト設定でリンクし直してください。",
    "ws.hubUnseen": "Den Hub が参照できないリポジトリ: {n} 件",
    "ws.hubTip":
      "このプロジェクトのエージェントは Hub の作業をこの Hub プロジェクトに保存します。プロジェクト設定で変更できます。",
    "ws.noServices": "このプロジェクトにはまだサービスがありません",
    "ws.defaultTag": "(デフォルト)",
    "pj.legacyRemoved": "空の default プロジェクトを削除しました。",
    "dlg.legacyT": "プロジェクト「default」の名前を変更しますか?",
    "dlg.legacy":
      "「デフォルト」はプロジェクトを指す設定になり、プロジェクト名ではなくなりました。",
    "dlg.legacyName": "新しい名前",
    "dlg.legacyKeep": "このまま",
    "ws.noProjects": "まだプロジェクトはありません。",
    "ws.noneYet": "プロジェクトなし",
    "ws.projectIs":
      "プロジェクトは、一緒に作業するリポジトリ、サービス、エージェントをまとめたものです。",
    "ws.askAgent": "__DEN_TITLE__ エージェントに設定を頼む",
    "ws.focusTip":
      "プロジェクトを指定しないと CLI のコマンドはここで実行されます。上部バーでプロジェクトを選ぶと、それがデフォルトにもなります。",
    "ws.pickTip":
      "ここでプロジェクトを選ぶとデフォルトにもなり、__DEN_CLI__ のコマンドはそこで実行されます。",
    "ws.none": "アクティブなプロジェクトはありません",
    "pc.title": "{name} の色",
    "pc.help":
      "エージェント、タブ、「宛先」の行に使われます。あなただけのもので、共有されません。「自動」なら色が自動で選ばれます。",
    "pc.auto": "自動",
    "pc.autoIs": "自動({colour})",
    "pc.save": "保存",
    "pc.change": "色を変える",
    "pc.changeFor": "{name} の色を変える",
    "pc.failed": "色を保存できませんでした: {err}",
    "pc.blue": "ブルー",
    "pc.teal": "ティール",
    "pc.green": "グリーン",
    "pc.purple": "パープル",
    "pc.pink": "ピンク",
    "pc.gold": "ゴールド",
    "pc.brown": "ブラウン",
    "pc.slate": "スレート",
    "set.workspace.colour": "色 · あなただけに表示",
    "set.workspace.gate_class": "ゲートのクラス",
    "set.workspace.gate_class.d":
      "このプロジェクトの重い実行が待つゲートのクラス。既定では「この Den」の Den 全体のクラス規則に従います。クラスの一覧と時間帯はそちらにあります。",
    "set.workspace.gate_class.default": "既定（Den 全体の規則）",
    "set.workspace.runtimes": "ランタイム: このプロジェクト",
    "set.workspace.runtimes.d":
      "このプロジェクトだけで各ランタイムが使うパス。「この Den」の Den 全体のパスより優先されます。消すと Den 全体のパスに戻ります。",
    "set.workspace.active": "有効",
    "set.workspace.active.d":
      "このプロジェクトのサービスを実行できるかどうか。無効にするとサービスを止め、ほかはそのまま残します。",
    "set.workspace.cli_default": "デフォルトプロジェクト",
    "set.workspace.cli_default.d": "プロジェクトを指定しないときに使われます。",
    "set.projects.default": "デフォルトプロジェクト",
    "set.projects.default.d": "プロジェクトを指定しないときに使われます。",
    "set.workspace.delete": "プロジェクトを削除",
    "set.workspace.delete.d":
      "このプロジェクトを Den から外します。フォルダー、リポジトリ、エージェントも消すかは選べます。",
    "set.ui.pa.on": "有効: サービスを実行できます",
    "set.ui.pa.off": "無効",
    "set.ui.pa.isDefault": "これはデフォルトのプロジェクトです",
    "set.workspace.colour.d":
      "このプロジェクトのエージェント、タブ、「宛先」の行、上部バーの表示に使う色です。「自動」なら毎回同じ色が選ばれます。あなただけのもので、共有も Hub への送信もされません。",
    "ws.manage": "プロジェクトを管理…",
    "ws.order.az": "A〜Z順",
    "ws.order.mine": "あなたの並び順",
    "ws.order.reset": "A〜Z順に戻す",
    "ws.order.help":
      "行のハンドルをドラッグするか、⋮ メニューの「上へ」/「下へ」を使います。新しいプロジェクトは、移動するまでA〜Z順の位置に入ります。",
    "ws.order.drag": "ドラッグして並べ替え",
    "ws.order.up": "上へ",
    "ws.order.down": "下へ",
    "ws.named.hub": "Hub の名前",
    "pname.label": "プロジェクト名",
    "pname.hubChip": "Hub の名前",
    "pname.hubHelp":
      "名前は Hub から来ます。変更するには Hub に依頼してください。Hub で人が判断します。",
    "pname.localHelp":
      "Den のヘッダー、一覧、ページに表示されます。Hub の名前を使うには、このプロジェクトを Hub にリンクしてください。",
    "pname.save": "名前を保存",
    "pname.saved": "保存しました。",
    "pname.empty": "名前を入力してください。空にはできません。",
    "pname.failed": "名前を保存できませんでした。",
    "pname.offline":
      "Hub に接続できません。Den が Hub から最後に受け取った名前を表示しています({n} 分前に確認)。",
    "pname.offlineNever":
      "Hub に接続できません。Den が Hub から最後に受け取った名前を表示しています。",
    "pname.retry": "再試行",
    "pname.retryW": "Hub に名前を問い合わせています…",
    "pname.retryS": "Hub が応答しました。名前は最新です。",
    "pname.retryF": "まだ Hub に接続できません。",
    "pname.rename": "名前を変更…",
    "pname.newName": "新しい名前",
    "pname.ask": "Hub に名前の変更を依頼",
    "pname.cancel": "キャンセル",
    "pname.askHelp":
      "保留中の変更として Hub に送ります。承認されるまで、ここの名前は変わりません。",
    "pname.pending": "「{to}」への名前変更は、Hub での決定待ちです。",
    "pname.openHub": "Hub で開く",
    "pname.askW": "Hub に「{name}」への名前変更を依頼しています…",
    "pname.askS": "依頼しました。Hub で人が決めます。",
    "pname.askF":
      "Hub は名前の変更を受け付けませんでした。名前は変わっていません。",
    "set.workspace.name": "名前",
    "set.shell.projectOrder": "プロジェクトの並び順",
    "ws.allN": "すべてのアクティブ ({n})",
    "ws.allTip":
      "アクティブなプロジェクトすべて。複数で定義されたサービスは一度だけ表示します",
    "ws.noneLabel": "なし",
    "ws.viewTitle":
      "表示: すべてのページに表示する範囲 ({ws})。表示の絞り込みだけで、何も起動・停止・ルーティングしません。",
    "ws.viewTitleFocus":
      "表示: 各ページに出るもの ({ws})。起動・停止・ルーティングは行いません。デフォルトプロジェクト: {focus}。",
    "ws.viewFailed": "表示を変更できませんでした: {msg}",
    "ws.focusFailed": "デフォルトプロジェクトを変更できませんでした: {msg}",
    "org.n": "{n} 個のプロジェクト",
    from: "{d} から",
    "act.pin": "ピン留め",
    "act.unpin": "ピン留めを外す",
    "act.visit": "開く",
    "act.visitX": "{s} を開く(新しいタブ)",
    "svp.label": "{s}: クイックパネル",
    "svp.more": "{s} のクイックパネル",
    "svp.notRunning": "停止中",
    "svp.up": "稼働 {d}",
    "svp.upNow": "稼働中",
    "svp.down": "停止: {c}",
    "svp.downNone": "停止",
    "svp.starting": "起動中…",
    "svp.stopped": "停止",
    "svp.noUrl": "URL なし",
    "svp.start": "開始",
    "svp.stop": "停止",
    "svp.restart": "再起動",
    "svp.logs": "ログ",
    "svp.stopping": "{s} を停止中",
    "svp.tests": "前回のテスト",
    "svp.testsOk": "✓ {t}",
    "svp.testsBad": "✗ 失敗 {t}",
    "svp.testsRun": "実行中…",
    "svp.testsNone": "—",
    "svp.runTests": "テストを実行",
    "svp.testsDone": "テスト成功: {s}",
    "svp.testsFailed": "テスト失敗: {s}",
    "svp.agents": "エージェント",
    "svp.noAgents": "このリポジトリにエージェントはいません。",
    "svp.onRepo": "このリポジトリ",
    "svp.alsoIn": "{p} のほかのエージェント · {n}",
    "svp.startAg": "{s} を開始",
    "svp.open": "開く",
    "svp.openAg": "{s} を開く",
    "svp.startHere": "ここでエージェントを開始",
    "svp.openSvc": "サービスで開く",
    "svp.openGraph": "グラフで開く",
    "graph.outside": "{s} は {ws} にあり、この表示の範囲外です。",
    "graph.showWs": "{ws} を表示",
    "svp.close": "閉じる",
    "ag.new.folder": "フォルダー（任意）",
    "ag.repo": "リポジトリ",
    "ag.repo.help":
      "そのリポジトリのサービスカードに表示されます。なし：プロジェクト全体に表示されます。",
    "ag.repo.auto": "フォルダーから判断",
    "ag.repo.none": "なし（プロジェクト全体）",
    "ag.link.change": "変更",
    "ag.link.relink": "再リンク",
    "ag.link.changeName": "{id} が作業するリポジトリを変更",
    "ag.link.missing": "リポジトリがありません",
    "ag.link.title": "{id} が作業するリポジトリ",
    "ag.link.help":
      "そのリポジトリのサービスカードに表示されます。なし：「{p} のほかのエージェント」に表示されます。",
    "ag.link.save": "保存",
    "ag.new.folderHelp":
      "プロジェクトのフォルダー内。空欄ならプロジェクトのフォルダー。",
    "act.pinX": "{s} をピン留め",
    "act.unpinX": "{s} のピン留めを外す",
    "toast.pinned": "{s} をピン留めしました",
    "toast.unpinned": "{s} のピン留めを外しました",
    "toast.unpinnedAll": "すべてのプロジェクトで {s} のピン留めを外しました",
    "toast.undo": "元に戻す",
    collapse: "折りたたむ",
    expand: "展開する",
    menu: "メニュー",
    skip: "本文へ移動",
    pages: "ページ",
    "search.ph": "ページ、サービス、操作を検索…",
    "status.checking": "確認中…",
    "status.none": "サービスがありません",
    "status.unchecked": "{n} 件未確認",
    "status.all": "{n} 件すべて正常",
    "status.some": "{ok}/{n} 件正常",
    "status.down": "{n} 件停止",
    "status.title": "{n} 件確認済み",
    "status.pending": "{n} 件保留中",
    "status.awaiting": "{n} 件確認中",
    "status.unknown": "状態不明",
    "status.unknownTip":
      "Den のサーバーが応答しないため、サービスの状態がわかりません",
    "chk.awaiting": "確認中",
    "chk.pending": "{what} — 保留中",
    "chk.check": "チェック",
    "chk.unchecked": "未確認",
    "chk.healthy": "正常",
    "chk.down": "停止",
    "chk.pendingWord": "保留中",
    "chk.checking": "確認中…",
    ms: "{n} ms",
    "fix.failedAt": "{line} · {at} に失敗",
    "fix.start": "起動",
    "fix.startX": "{s} を起動",
    "fix.logs": "ログ",
    "fix.logsX": "{s} のログ",
    "row.name": "{id}、{state}",
    "row.nameMs": "{id}、{state}、{ms}",
    "drawer.title": "状態",
    "drawer.refresh": "もう一度確認",
    "drawer.close": "閉じる",
    "drawer.attention": "要対応",
    "drawer.nothing": "対応が必要なものはありません。",
    "drawer.everything": "すべて",
    "drawer.okTip": "確認済みサービス {n} 件中 {ok} 件が正常",
    "toast.openWs": "実行するにはプロジェクトを開いてください",
    "kind.page": "ページ",
    "kind.service": "サービス",
    "kind.app": "アプリ",
    "kind.action": "操作",
    "kind.setting": "設定",
    "kind.workspace": "プロジェクト",
    "pal.goWs": "プロジェクト {ws} へ移動",
    "pal.repos": "{n} 個のリポジトリ",
    "pal.restart": "{s} を再起動",
    "pal.results": "結果",
    "pal.move": "↑↓ で移動",
    "pal.open": "↵ で開く",
    "pal.newTab": "{mod}↵ 新しいタブ",
    "pal.close": "esc で閉じる",
    "pal.none": "一致するものはありません",
    "pal.count": "{n} 件",
    "runs.title": "実行",
    "runs.n": "{n} 件実行中",
    "runs.aria": "実行、{n} 件実行中",
    "runs.last": "前回の実行: {s}",
    "runs.none": "実行なし",
    "runs.empty":
      "まだ何も実行していません。どのページの出力もここに表示されます。",
    "runs.toast":
      "まだ何も実行していません。ページの出力はここに表示されます。",
    "runs.all": "すべての実行",
    "runs.allTip": "{ws} の実行を表示中。押すとすべての実行を表示します",
    "runs.allOn": "すべての実行を表示中。押すと {ws} の実行だけを表示します",
    "dock.done": "{s} 秒で完了",
    "dock.failed": "{s} 秒で失敗",
    "run.nothingRan":
      "– {d} で何も実行されませんでした。成功も失敗もありません。",
    "run.nothingRanShort": "何も実行されず（{d}）",
    "v.v_cancelled": "キャンセル",
    "dock.close": "実行を隠す",
    "dock.show": "実行を表示",
    "dock.copy": "コピー",
    "dock.copied": "コピーしました",
    "dock.clear": "クリア",
    "dock.closeRun": "{s} を閉じる",
    "dock.err": "失敗",
    "dock.last": "前回の実行: {s} ↗",
    "dock.resize": "ドラッグしてサイズを変更",
    "lock.waiting": "管理者パスワードが必要です",
    "lock.needs": "{cmd} に管理者パスワードが必要です",
    "lock.cmd": "コマンド",
    "lock.cfg":
      "パスワードの保存はオフです: {file} で secrets.provider と secrets.refs.sudo を設定してください。",
    "lock.update": "保存したパスワードを更新",
    "lock.saveTo": "{s} に保存",
    "lock.pw": "管理者パスワード",
    "lock.go": "続行",
    "lock.note":
      "Den はこれを sudo にだけ使います。エージェントは入力できません。",
    "lock.saved": "このセッションの間、管理者パスワードを保持します",
    "lock.savedTo":
      "このセッションの間、管理者パスワードを保持し、{s} に保存しました",
    "lock.saveFailed":
      "このセッションの間は保持しますが、{s} への保存に失敗しました: {err}",
    "lock.wrong": "パスワードが違います。もう一度お試しください",
    "lock.reqFailed": "リクエストに失敗しました。サーバーは動いていますか?",
    "v.title": "変更履歴を見る",
    "cl.title": "新着情報",
    "cl.close": "閉じる",
    "cl.gotIt": "OK",
    "cl.none": "項目がありません。",
    "cl.copyMd": "Markdown としてコピー",
    "cl.copyMdX": "v{v} を Markdown としてコピー",
    "cl.copySlack": "Slack 用にコピー",
    "cl.copySlackX": "v{v} を Slack 用にコピー",
    "cl.copyFailed": "コピーに失敗しました。もう一度お試しください",
    "cl.latest": "最新のみ表示",
    "cl.all": "すべてのバージョンを表示 (以前のもの {n} 件)",
    "stale.title":
      "この {cli} web サーバーは作業ツリーより古いコードで動いています。クリックすると再起動して変更を反映します。実行中のデプロイは GitHub で続き、開いているデプロイログは再読み込み後に再接続します。",
    "stale.aria": "古いサーバー: 再起動",
    "stale.label": "古いサーバー",
    "stale.restart": "再起動",
    "rd.menu": "Den を再起動",
    "wsd.title": "「{ws}」にはエージェントがあります ({n})",
    "wsd.running": "実行中",
    "wsd.move": "移動先",
    "wsd.moveRunning":
      "実行中のエージェントはターンの終了後、同じ会話のまま移動します。",
    "wsd.stop": "停止して削除する",
    "wsd.stopHelp": "会話は残ります。元に戻すと 1 時間以内なら復元できます。",
    "wsd.cancel": "キャンセル",
    "wsd.go": "プロジェクトを削除",
    "dlg.ok": "OK",
    "dlg.cancel": "キャンセル",
    "dlg.close": "閉じる",
    "dlg.keep": "残す",
    "dlg.delete": "削除",
    "dlg.delStacks": "スタックは停止し、データは残ります。",
    "dlg.stkMayN":
      "「{ws}」はまだ削除されていません。{n} 個のスタックが実行中の可能性があります。",
    "dlg.stkMay1":
      "「{ws}」はまだ削除されていません。スタックが 1 個実行中の可能性があります。",
    "dlg.stkRunN":
      "「{ws}」はまだ削除されていません。{n} 個のスタックが実行中です。",
    "dlg.stkRun1":
      "「{ws}」はまだ削除されていません。スタックが 1 個実行中です。",
    "dlg.stkLineN": "次のスタックを停止できませんでした: {names}。",
    "dlg.stkLine1": "スタック {names} を停止できませんでした。",
    "dlg.stkDocker": "Docker が応答しませんでした。",
    "dlg.stkDataN": "データはそのままです。",
    "dlg.stkData1": "データはそのままです。",
    "dlg.stkRetry": "もう一度試す",
    "dlg.delProjT": "「{ws}」を削除しますか?",
    "dlg.delEmpty": "リポジトリもエージェントもありません。",
    "dlg.delRest":
      "次に、フォルダー、リポジトリ、エージェントの扱いを選びます。",
    "dlg.cliNext": "新しいデフォルトプロジェクト",
    "dlg.wHead": "このコンピューターにしかない作業",
    "dlg.wCommits": "未プッシュのコミット {n} 件",
    "dlg.wFiles": "未コミットのファイル {n} 件",
    "dlg.wStashes": "スタッシュ {n} 件",
    "dlg.wUnreadable":
      "Den が確認できなかったため、未プッシュの作業がある可能性があります",
    "dlg.wNever":
      "ブランチ {branch} は一度もプッシュされていません（{n} コミット）",
    "dlg.wTick": "この作業も削除する: {names}",
    "dlg.wLoose": "どのリポジトリにも入っていないファイル: {names}",
    "dlg.wNeedTick":
      "この作業を削除するにはチェックを入れるか、「残す」を押してください。",
    "dlg.wCleanDir":
      "今確認しました: このフォルダーの作業はすべて、このコンピューターが最後にフェッチした {age}の時点でプッシュ済みです。",
    "dlg.wCleanRepos":
      "今確認しました: これらのリポジトリーの作業はすべて、このコンピューターが最後にフェッチした {age}の時点でプッシュ済みです。",
    "dlg.wNoRepos":
      "今確認しました: このフォルダーに Git リポジトリーはありません。",
    "dlg.wIgnored": "Git が無視しているファイル: {names}",
    "dlg.wMore": "ほか {n} 件",
    "dlg.wTrees": "未保存の作業がある連携ワークツリー {n} 件",
    "dlg.dirT": "フォルダーも削除しますか?",
    "dlg.dir":
      "このマシンからプロジェクトのディレクトリも削除しますか?\n\n{dir}\n\nディレクトリ内のファイルはすべて削除されます。",
    "dlg.reposT": "リポジトリも削除しますか?",
    "dlg.devRepos":
      "このマシンから開発用に管理しているリポジトリ {n} 個も削除しますか?\n\n{list}",
    "dlg.denRepos":
      "このプロジェクトだけが使う管理リポジトリ {n} 個も削除しますか?\n\n{list}\n\nほかのプロジェクトはこれらのクローンを使っていません。",
    "dlg.renameT": "プロジェクト名を変更",
    "dlg.rename": "プロジェクト「{ws}」の新しい名前:",
    "dlg.renameGo": "名前を変更",
    "dlg.editorFail":
      "Terminal.app を自動で開けませんでした。\n\nターミナルで次を実行してください:\n\n  {cmd}\n\n{msg}",
    "dlg.termFail":
      "ターミナルを自動で開けませんでした。\n\nターミナルで次を実行してください:\n\n  {cmd}\n\n{msg}",
    "rd.restarting": "Den を再起動しています…",
    "rd.back": "Den が戻りました。",
    "busy.linkW": "プロジェクトをリンクしています…",
    "busy.linkS": "完了: {names} を Hub にリンクしました。",
    "busy.linkF": "プロジェクトをリンクできませんでした。",
    "busy.connW": "Hub に接続しています…",
    "busy.connS": "Hub に接続しました。",
    "busy.connF": "Hub に接続できませんでした。",
    "busy.startW": "{name} を開始しています…",
    "busy.startS": "{name} を開始しました。",
    "busy.startF": "{name} を開始できませんでした。",
    "busy.termW": "ターミナルを開いています…",
    "busy.termS": "ターミナルを開きました。",
    "busy.schAllowW": "スケジュールを許可しています…",
    "busy.schAllowS": "許可しました。次の時刻に実行されます。",
    "busy.schAllowF": "スケジュールを許可できませんでした。",
    "busy.schRunW": "予定のチェックを開始しています…",
    "busy.schRunS": "開始しました。結果はベルに届きます。",
    "busy.schRunF": "予定のチェックを開始できませんでした。",
    "busy.termF": "ターミナルを開けませんでした。",
    "busy.sayW": "{name} に送信しています…",
    "busy.sayS": "{name} に送信しました。",
    "busy.sayF": "{name} に送信できませんでした。",
    "busy.emcW": "ウェブアプリを許可しています…",
    "busy.emcS": "ウェブアプリを許可しました。",
    "busy.emcF": "ウェブアプリを許可できませんでした。",
    "agc.kept": "メッセージはそのまま残っています。",
    "busy.restartW": "{name} を再起動しています…",
    "busy.restartS": "{name} を再起動しました。",
    "busy.restartF": "{name} を再起動できませんでした。",
    "busy.hqCancelW": "{name} の引き継ぎ待ちを取り消しています…",
    "busy.hqCancelS": "{name} の引き継ぎ待ちを取り消しました。",
    "busy.hqCancelF": "{name} の引き継ぎ待ちを取り消せませんでした。",
    "busy.modeW": "{name} のモードを設定しています…",
    "busy.packsW": "{name} のスキルパックを設定しています…",
    "busy.packsS": "{name} のスキルパックを設定しました。",
    "busy.packsF":
      "{name} のスキルパックを設定できませんでした。何も変わっていません。",
    "busy.modeS": "{name} のモードを設定しました。",
    "busy.modeF":
      "{name} のモードを設定できませんでした。何も変わっていません。",
    "keep.label": "ログアウト後もエージェントを動かす",
    "keep.warn":
      "そこではエージェントはログインキーチェーンではなく、シークレットストアの長期トークンでサインインします。",
    "keep.apply": "適用",
    "keep.pending":
      "保存済みですが、まだ適用されていません。「適用」を押してください。",
    "keep.w": "適用しています…",
    "keep.s": "適用しました。__DEN_TITLE__ が再起動します。",
    "keep.needs": "管理者パスワードが必要です。",
    "keep.failed": "適用されませんでした。何も変わっていません。",
    "busy.edgeW": "エッジを起動しています…",
    "busy.edgeS": "エッジを起動しました",
    "busy.edgeF": "エッジを起動できませんでした。",
    "edge.adopted.title":
      "この edge は den-edge が管理しています",
    "edge.adopted.line":
      "この edge は den-edge が管理しているため、Den は変更しません。戻すには、den-edge で引き継ぎを取り消してください。Den のサインイン用 Cookie は Web ポートごとの名前で、そのポートが変わることがあるため、もう一度サインインが必要になる場合があります。",
    "edge.adopted.docs":
      "取り消し方",
    "busy.testPersonW": "テスト用の人物を設定しています…",
    "busy.testPersonS": "テスト用の人物を設定しました",
    "busy.testPersonF": "テスト用の人物を設定できませんでした。",
    "keep.onNow": "オン: ログアウト後もエージェントは動き続けます。",
    "keep.offNow": "オフ: ログアウトするとエージェントは止まります。",
    "keep.saved":
      "保存しました。__DEN_TITLE__ はすでにこの方法で動いています。",
    "keep.noService":
      "保存しました。__DEN_TITLE__ がサービスとして動くと適用されます: __DEN_CLI__ service install",
    "keep.refused": "管理者パスワードがないため、何も変わっていません。",
    "keep.offer":
      "まだ設定されていないため、ログアウトでエージェントは止まります。オンにして「適用」を押してください（管理者パスワードを一度だけ求めます）。",
    "keep.noToken":
      "サインイン用トークンがありません: ログアウト後、エージェントはサインインできません。トークンは {runtime} にサインインすると作られます ({docs})。下の {field} に貼り付けてください。",
    "keep.credKeychain":
      "ストアの認証情報がログインキーチェーンにあり、常時稼働のサービスからは届かないことがあります。file: か env: を使ってください（docs/always-on-gate.md を参照）。",
    "keep.setup":
      "ターミナルでの作業はこれだけです: これを実行し、開いたブラウザーでサインインして、表示されたトークンをここに貼り付けてください。",
    "keep.copy": "コピー",
    "keep.tokenLabel": "サインイン用トークン",
    "keep.tokenSave": "保存",
    "keep.tokenFailed": "保存されませんでした: {error}",
    "keep.tokenClear": "削除",
    "keep.clearTitle": "サインイントークンを削除しますか?",
    "keep.clearAsk":
      "シークレットストアから削除されます。「ログアウト後もエージェントを動かす」のエージェントは、新しいトークンを設定するまでサインインできません。",
    "keep.clearOk": "削除",
    "keep.clearW": "サインイントークンを削除しています…",
    "keep.clearS": "削除しました。",
    "keep.clearF": "サインイントークンを削除できませんでした。",
    "keep.noTokenNotNeeded":
      "サインイン用トークンはありません。「ログアウト後もエージェントを動かす」のときだけ必要です。",
    "keep.processLocal": "このプロセスのみ: Den が再起動するまで保持されます。",
    "keep.gap.store":
      "常時稼働のサービスは、ログインキーチェーンにある {store} のトークンを開けません。そのトークンをファイルに保存するか、この設定をオフにしてください。",
    "keep.gap.gh":
      "常時稼働のサービスは、ログインキーチェーンにある gh のトークンを開けません。gh auth login --insecure-storage を実行するか、この設定をオフにしてください。",
    "keep.keyring":
      "{store} はトークンをログインキーチェーンに保存しており、常時稼働のサービスからは開けません。「ログアウト後もエージェントを動かす」をオフにしてから、サインイン用トークンをもう一度保存してください。",
    "keep.keyring.store": "シークレットストア",
    "keep.noStore":
      "このインストールにはシークレットストアがないため、サインイントークンを保存できません。先に secrets.provider を 1password か doppler に設定してください。",
    "keep.tokenSet":
      "エージェントは {date} に保存したトークンでサインインします。",
    "keep.tokenStore": "エージェントは {store} のトークンでサインインします。",
    "keep.tokenOld":
      "サインイン用トークンは {n} 日前に保存され、有効期間はおよそ1年です。新しいトークンは {runtime} にサインインすると作られます ({docs})。下の {field} に貼り付けてください。",
    "keep.docs": "サインインのドキュメント",
    "keep.runtimeAny": "エージェントの CLI",
    "acct.title": "{vendor} アカウント",
    "acct.default": "{vendor} アカウント {letter}",
    "acct.add": "{vendor} アカウントを追加",
    "acct.none": "トークンなし。",
    "acct.set": "トークンは {date} に保存されました。",
    "acct.setUnknown": "トークンは保存されています。",
    "acct.first": "エージェントはこれでサインインします。",
    "acct.tokenLabel": "{name} のサインイン用トークン",
    "acct.tokenSave": "サインイン用トークンを保存",
    "acct.up": "上へ",
    "acct.down": "下へ",
    "acct.failed": "保存できませんでした: {error}",
    "busy.askAllowW": "確認しています…",
    "busy.askAllowS": "確認しました。ダイアログで許可してください。",
    "busy.askAllowF": "確認できませんでした。",
    "busy.pushTestW": "テスト通知を送信中…",
    "busy.pushTestS":
      "テスト通知を送りました。結果はデバイスごとに表示されます。",
    "busy.pushTestF": "テスト通知を送信できませんでした。",
    "busy.pushForgetW": "このデバイスを削除中…",
    "busy.pushForgetS": "このデバイスはプッシュを受け取らなくなりました。",
    "busy.pushForgetF": "このデバイスを削除できませんでした。",
    "busy.saveW": "保存しています…",
    "busy.saveS": "保存しました。",
    "busy.saveF": "保存できませんでした。",
    "rd.reconnects": "Den が戻ると、このページは自動で再接続します。",
    "rd.version": "バージョン {v}。",
    "rd.notBack": "Den が戻りませんでした。",
    "rd.notBackB":
      "まだ起動中かもしれません。少し待ってからもう一度確認してください。",
    "rd.setButton": "Den を再起動",
    "um.label": "外観",
    "um.title": "外観とテーマ",
    "um.appearance": "外観",
    "um.system": "システム",
    "um.dark": "ダーク",
    "um.light": "ライト",
    "um.theme": "テーマ",
    "um.language": "言語",
    "um.all": "すべての設定",
    "cmd.appearance": "外観: {mode}",
    "cmd.theme": "テーマ: {name}",
    "cmd.language": "言語: {name}",
    "theme.orgDefault": "組織の既定 ({name})",
    "theme.pinned": "{name} (固定)",
    "theme.notInstalled":
      "テーマ {id} がインストールされていないため、{inUse} を使用しています",
    "theme.invalid":
      "テーマ {id} が無効なため ({why})、{inUse} を使用しています",
    "theme.invalidBare": "テーマ {id} が無効なため、{inUse} を使用しています",
    "api.network": "Den のサーバーが {what} に応答しませんでした",
    "api.failed": "{what} に失敗しました",
    "api.request": "リクエスト {id}",
    "api.retry": "再試行",
    "api.copy": "詳細をコピー",
    "api.copied": "コピーしました",
    "api.close": "閉じる",
    "api.retried": "完了",
    "net.down": "Den のサーバーが応答しません — 再試行しています",
    "net.next": "{s} 秒後に再試行",
    "net.now": "今すぐ再試行",
    "upd.msg": "Den の新しいバージョンがあります。",
    "upd.reload": "再読み込み",
    "upd.notNow": "後で",
    "upd.cancel": "キャンセル",
    "upd.ask":
      "このページに保存していないテキストがあります。それでも再読み込みしますか?",
    "upd.region": "更新",
    "err.404.title": "ページが見つかりません",
    "err.404.sub": "{path} には何もありません",
    "err.404.lead": "このアドレスにはページがありません。",
    "err.404.mean": "{page} のことですか?",
    "err.404.stale":
      "このページは Den {onDisk} で追加されたものかもしれません。サーバーはまだ {loaded} で動いています。",
    "err.404.plugin":
      "このページは {name} プラグインのものですが、このディストリビューションにはインストールされていません。",
    "err.404.pluginLocked":
      "このページは {name} プラグインのものです。plugins.lock.json にはありますが、ファイルがありません。",
    "err.404.pluginNoPage":
      "{name} プラグインはインストールされていますが、ここにページはありません。",
    "err.404.workspaces": "プロジェクトへ",
    "err.404.search": "検索",
    "err.404.pages": "ページ",
    "err.500.title": "問題が発生しました",
    "err.500.sub": "サーバーで {what} が失敗しました",
    "err.500.lead":
      "このページの応答中にサーバーでエラーが起きました。再試行するか、報告用に詳細をコピーしてください。サーバーのログに同じリクエスト ID で全文があります。",
    "err.500.what": "失敗したもの",
    "err.500.time": "時刻",
    "err.500.id": "リクエスト ID",
    "err.500.version": "バージョン",
    "err.421.title": "アドレスが違います",
    "err.421.lead":
      "このサーバーは自身のアドレスでのみ応答するため、別の名前のページからは届きません。",
    "err.421.open": "localhost で開く",
    "err.starting.title": "Den を起動しています",
    "err.starting.lead":
      "Den は起動したばかりで、このアドレスではまだ準備ができていません。このページはまもなく自動でもう一度試します。",
    "err.link.title": "このエージェントへのリンクは開けません",
    "err.link.project": "この Den にプロジェクト {project} はありません。",
    "err.link.agent":
      "プロジェクト {project} にエージェント {agent} はありません。削除された可能性があります。",
    "err.link.context_scheme":
      "リンクのコンテキストは http または https のウェブアドレスである必要があります。",
    "err.link.context_long":
      "リンクのコンテキストが {max} 文字を超えています。上限は 設定 › 埋め込み で設定します。",
    "err.link.agents": "エージェントを開く",
    "err.refused.title": "リクエストが拒否されました",
    "err.signin.terminal": "ターミナルを使うにはサインインしてください",
    "err.signin.agents": "エージェントを起動するにはサインインしてください",
    "err.signin.sub": "このブラウザはサインインしていません",
    "err.signin.lead": "{cmd} を実行し、表示されたリンクを開いてください。",
    "err.signin.expiredTitle": "サインインリンクの期限切れ",
    "err.signin.local":
      "サインインはアドレスごとです。このページは {host} にあります。サインイン済みの localhost で同じページを開いてください。",
    "err.signin.atAddress": "{name} のサインインは {address} で行います",
    "err.signin.offerTitle": "{alias} を {name} のアドレスにする",
    "err.signin.offerLoop":
      "{name} のアドレスは {url} ですが、これはそのマシンでしか開けないため、サインインでそこへ移動できません。",
    "err.signin.offerWrong":
      "{name} のアドレスは {url} ですが、ここからは使えません。",
    "err.signin.offerUnset": "{name} にはまだアドレスがありません。",
    "err.signin.offerHow":
      "下で {name} のオーナーとしてサインインしてください（GitHub、またはそのマシンで承認するコード）。そのあと {alias} をアドレスにすると、ここでサインインできます。",
    "err.signin.copy": "コマンドをコピー",
    "err.signin.title": "{name} にサインイン",
    "err.signin.where":
      "別のコンピューターから {name} を開いています。{name} は {host} で動いているため、あなた本人であることを確認する必要があります。",
    "err.signin.ghStep1":
      "{host} で {cmd} を実行するか、そちらで 設定 › アクセス を使います。",
    "err.signin.ghStep2":
      "コードが表示されます。github.com/login/device で入力して承認します。",
    "err.signin.ghStep3":
      "ここに戻り、同じ GitHub アカウントで「GitHub でサインイン」を押します。",
    "err.signin.ghOwner": "オーナー: @{login}",
    "err.signin.ghOnly":
      "この方法でサインインできるのはオーナーの GitHub アカウントだけです。それ以外の人は「このコンピューターを承認」を使ってください。",
    "err.signin.ghLearn": "詳しく見る",
    "err.signin.claimTitle": "GitHub アカウントを接続",
    "err.signin.claimLead":
      "{name} にはまだオーナーがいません。GitHub アカウントを接続して、自分のものにします。",
    "err.signin.claimOrg":
      "GitHub の {org} 組織のメンバーは、{host} 上のブラウザーでこれを登録できます。",
    "err.signin.claimHere": "これは自分のコンピューター: GitHub を接続",
    "err.signin.claimHereOn": "{host} 上で: GitHub を接続",
    "err.signin.claimOrgOnly":
      "GitHub の {org} 組織のメンバーは、{host} 上のブラウザーからこれを登録できます。このページを {host} で開くか、どこからでもサインインできるよう web.owner_github を設定してください。",
    "err.signin.claimAs": "@{login} としてサインイン",
    "err.signin.claimChecking": "ここが {host} か確認しています…",
    "err.signin.githubRefused":
      "@{login} はこの {name} のオーナーではありません。GitHub でサインインを使えるのはオーナーのアカウントだけです。代わりに「このコンピューターを承認」を使ってください。",
    "err.signin.approveOr": "または、このコンピューターを承認",
    "err.signin.approve": "このコンピューターを承認",
    "err.signin.step1":
      "{host} で(このコンピューターではありません)次を実行します:",
    "err.signin.step1Or":
      "または、{host} 上で {name} を開き、設定 › アクセス › 承認待ちのデバイス に進みます。",
    "err.signin.step2":
      "承認されると、このページは自動でサインインします。コードの有効期限は 10 分です。",
    "err.signin.waiting": "承認を待っています…",
    "err.signin.allowFrom":
      "サインイン済みのブラウザ（{host} または別のコンピュータ）で {name} を開いてください。このコードで「このコンピュータを許可しますか？」と表示されます。そこで許可してください。",
    "err.signin.pairOther": "その他の方法：Den のコンピュータでコマンドを実行",
    "err.signin.windowsSteps":
      "Windows ターミナルか PowerShell を開き、これを貼り付けて Enter キーを押します。",
    "err.signin.nothingOpened":
      "何も開きませんでしたか?下のコマンドをコピーして、ターミナルアプリに貼り付けてください。",
    "err.signin.noTerminal":
      "{host} のターミナルがありませんか?このコンピューターで次を実行します:",
    "err.signin.openTerminal": "ターミナルを開く",
    "err.signin.sshUserNote":
      "{host} のアカウント({user})とそのパスワード、または SSH キーでログインします。",
    "err.signin.sshNote":
      "「ターミナルを開く」はターミナルアプリで ssh://{target} を開きます。{target} への SSH アクセスが必要です。",
    "err.signin.whyTitle": "なぜ?",
    "err.signin.whyText":
      "{name} は {host} でターミナルやエージェントを起動できるため、オーナーであることを証明した人だけを通します。これはコンピューターごとに一度だけで、サインインしたままになります。",
    "err.signin.other": "その他の方法({cmd} による一回限りのリンク)",
    "err.signin.otherStep":
      "{host} で(このコンピューターではありません)次を実行し、表示されたリンクをこのブラウザで開きます:",
    "err.signin.whereAway":
      "{host} で、または ssh で接続して、これを実行します。表示されたリンクをこのブラウザーで開きます。",
    "err.signin.sshFirst": "{host} にいない場合は、先に接続します:",
    "err.signin.code.too_many_requests":
      "このアドレスからのサインイン要求が多すぎます。1 分待ってから、もう一度お試しください。",
    "err.signin.code.too_many_waiting":
      "承認を待っているデバイスが多すぎます。数分待ってから、もう一度お試しください。",
    "err.signin.whereLocal":
      "{name} はこのコンピューターで動いています。このブラウザがあなたであることを確認するため、一度サインインしてください。サインインは続きます。",
    "err.signin.step1Local": "このコンピューターのターミナルで次を実行します:",
    "err.signin.otherLocal":
      "その他の方法({cmd} が一回限りのサインインリンクを開きます)",
    "err.signin.otherStepLocal":
      "このコンピューターのターミナルで次を実行します。このページがサインインした状態で開きます:",
    "shell.signin.line": "ここで変更するにはサインインしてください。",
    "shell.signin.btn": "サインイン",
    "shell.view.title": "閲覧専用",
    "shell.view.line":
      "{agent} がこのページを見ています。ここでは何も変更できません。この表示は数分で終わります。",
    "shell.view.off": "閲覧専用: ここでは何も変更されません",
    "err.signin.codeExpired": "このコードは期限切れです。",
    "err.signin.codeDenied": "このコンピューターは {host} で拒否されました。",
    "err.signin.codeFailed":
      "{name} からコードを取得できませんでした。もう一度お試しください。",
    "err.signin.pairStartLead":
      "{host} またはほかのコンピューターで、すでに {name} にサインインしているブラウザーからコードでサインインします。",
    "err.signin.pairStart": "ほかのコンピューターからサインイン",
    "err.signin.newCode": "新しいコードを取得",
    "err.signin.youreIn": "サインインしました。",
    "err.signin.expiredLead":
      "このサインインリンクは期限切れか、使用済みです。下から改めてサインインしてください。",
    "err.signin.pairLinkLead":
      "このブラウザーを入れるには、すでにサインインしているブラウザーで承認してください。そちらで 設定 › アクセス を開き、下のコードを承認します。",
    "err.signin.pairLinkWaiting":
      "サインイン済みのブラウザーでの承認を待っています…",
    "err.signin.pairLinkDenied":
      "このブラウザーは拒否されました。サインインするには、新しいコードを取得し、サインイン済みのブラウザーで承認してください。",
    "err.signin.pairLinkEnded":
      "このリクエストは終了しました。新しいコードを取得して、もう一度承認してください。",
    "err.signin.confirmLead":
      "{host} で web login が表示したコードを入力してください:",
    "err.signin.confirmGo": "サインイン",
    "err.signin.codeLabel": "サインインコード",
    "err.signin.codeProgress": "{total} 文字中 {n} 文字入力済み",
    "err.signin.codeChecking": "確認しています…",
    "err.signin.confirmWrong":
      "コードが正しくありません。web login の表示を確認して、もう一度お試しください。",
    "err.signin.confirmBusy":
      "試行回数が多すぎます。1 分待ってからもう一度お試しください。",
    "err.signin.confirmGone":
      "このリンクはもう使えません。{host} で web login をもう一度実行して新しいリンクを取得してください。",
    "err.signin.confirmWhy":
      "リンクだけでは足りません。{host} に表示されたコードも必要なので、他の人がリンクを見てもサインインできません。",
    "err.signin.methods.title": "{name} にサインインする方法",
    "err.signin.methods.ready": "ここで設定済み",
    "err.signin.methods.notReady": "ここでは未設定",
    "err.signin.methods.hostOnly": "{host} でのみ",
    "err.signin.methods.github": "GitHub でサインイン",
    "err.signin.methods.githubReady":
      "下の「GitHub でサインイン」を使ってください。どのコンピューターからでも使えます。",
    "err.signin.methods.githubNoClient":
      "GitHub App のクライアント ID（{setting}）が設定されていません。{host} で人が {file} に設定し、そこで {restart} を実行します。",
    "err.signin.methods.githubNoOwner":
      "所有者がまだ GitHub でリンクされていないため、他のコンピューターからは誰も使えません。",
    "err.signin.methods.pair": "このデバイスからサインインを依頼",
    "err.signin.methods.pairReady":
      "{name} にサインイン済みのブラウザーで、このページに表示されたコードを入力すると承認されます。",
    "err.signin.methods.pairNone":
      "{name} にサインインしているブラウザーがまだないため、誰もこのデバイスを承認できません。",
    "err.signin.methods.ask": "サインインを依頼",
    "err.signin.methods.terminal": "{host} のターミナルからのリンク",
    "err.signin.methods.terminalHow":
      "{host} のターミナルで {cmd} を実行し、表示されたリンクを開きます。",
    "err.signin.methods.stuck":
      "{name} にはまだ他のコンピューターからサインインできません。GitHub でのサインインが設定されておらず、このデバイスを承認できる、{name} にサインイン済みのブラウザーもありません。",
    "err.signin.methods.fixClient":
      "解決するには、{host} で {file} の {setting} に GitHub App のクライアント ID を設定し、{restart} を実行します。そうすれば、どのコンピューターからでも GitHub でサインインできます。",
    "err.signin.methods.fixOwner":
      "解決するには、所有者を GitHub でリンクします。{host} で {cmd} を実行してください。そうすれば、どのコンピューターからでも GitHub でサインインできます。",
    "err.signin.methods.fixFirst":
      "または、{host} 本体で最初のサインインを済ませてください。そのブラウザーからこのデバイスを承認できます。",
    "err.signin.firstRunHere":
      "{name} はまだセットアップされていません。最初のサインインは {host} 本体で行ってください。そこでセットアップリンクを開くか、自分のターミナルで web login を実行します。",
    "err.signin.tooManyRequests":
      "このアドレスからのサインイン要求が多すぎます。1 分待ってから、もう一度リンクを開いてください。",
    "err.signin.tooManyWaiting":
      "{name} で承認待ちのデバイスが多すぎます。数分待ってから、もう一度リンクを開いてください。",
    "err.signin.claimSetUp":
      "{name} はすでにセットアップ済みのため、セットアップリンクだけではサインインしません。サインイン済みのブラウザーで 設定 › アクセス を開き、下のコードを承認してください。",
    "err.signin.github": "GitHub でサインイン",
    "err.signin.githubEnter": "{url} でこのコードを入力してください:",
    "err.signin.githubOpen": "GitHub を開く",
    "err.signin.githubWaiting": "GitHub での承認を待っています…",
    "err.signin.githubDone": "サインインしました。読み込み中…",
    "err.signin.githubExpired": "承認される前にコードの有効期限が切れました。",
    "err.signin.githubDenied": "GitHub でリクエストがキャンセルされました。",
    "err.signin.githubBusy":
      "進行中のサインインが多すぎます。数分後にもう一度お試しください。",
    "err.signin.githubFailed":
      "GitHub に接続できませんでした。もう一度お試しください。",
    "err.signin.githubAgain": "やり直す",
    "err.422.title": "設定が無効です",
    "err.422.sub": "ディストリビューションの設定が検証に失敗しました",
    "err.422.lead":
      "設定を読むページは、設定が検証に通るまで待機します。下の各キーを直してください。その間も設定とログは使えます。",
    "err.422.file": "ファイル",
    "err.422.key": "キー",
    "err.422.problem": "問題",
    "err.422.cmd": "ターミナルで同じ内容を見るには、次を実行します:",
    "err.422.reload": "直したら再読み込み",
    "err.422.logs": "ログを開く",
    "err.422.settings": "設定を開く",
    "set.appearance.mode": "モード",
    "set.appearance.theme": "テーマ",
    "set.language": "言語",
    "set.time_zone": "タイムゾーン",
    "set.appearance.org-theme": "組織の既定テーマ",
    "set.editor": "既定の IDE",
    "set.server.server_agent": "__DEN_TITLE__ エージェント",
    "set.server.server_agent.d":
      "__DEN_TITLE__ 自身のエージェントです。新しいバージョンを扱い、__DEN_TITLE__ の設定を手伝います。起動できるのは人だけです。",
    "set.server.self_update": "新しいバージョン",
    "set.server.self_update.d":
      "新しい __DEN_TITLE__ が出たとき。先に確認する: 更新はベルで許可を待ちます。自動で更新する: __DEN_TITLE__ は落ち着いたときに更新し、新しいバージョンが起動しなければ元に戻します。",
    "set.server.self_update.o.ask": "先に確認する",
    "set.server.self_update.o.auto": "自動で更新する",
    "set.server.pin_commit": "__DEN_TITLE__ 自身の更新をコミット",
    "set.server.pin_commit.d":
      "__DEN_TITLE__ が自分で更新した後、固定した新しいバージョンをどうするか。プッシュ: __DEN_TITLE__ がコミットしてプッシュします。プルリクエスト: 確認できるように専用のブランチに置きます。オフ: あなたかエージェントがコミットします。",
    "set.server.pin_commit.o.push": "プッシュ",
    "set.server.pin_commit.o.pr": "プルリクエスト",
    "set.server.pin_commit.o.off": "オフ",
    "set.server.pin_commit.find": "pin ピン 固定 更新 コミット プッシュ",
    "set.server.update_check": "更新の確認",
    "set.server.update_check.d":
      "「新しいバージョン」の設定の出どころと、__DEN_TITLE__ が最後に新しいバージョンを確認した時刻と次の確認の時刻。",
    "set.ui.suFrom.user": "あなたの設定",
    "set.ui.suFrom.dist": "共有の設定から。次の起動で反映されます",
    "set.ui.suFrom.default": "既定値: 確認",
    "set.ui.ucOff": "確認はオフです",
    "set.ui.ucNone": "まだ確認していません",
    "set.ui.ucLast": "最後の確認 {t}: {did}",
    "set.ui.ucNext": "次回 {t}",
    "set.ui.ucDid.asked": "{v} が出ました。許可を待っています",
    "set.ui.ucDid.waiting": "{v} が出ました。落ち着いたときを待っています",
    "set.ui.ucDid.waitAllow":
      "{v} が出ました。待機中: __DEN_TITLE__ エージェントがあなたの許可を待っています",
    "set.ui.ucDid.waitAsked":
      "{v} が出ました。待機中: __DEN_TITLE__ エージェントがあなたに質問しました",
    "set.ui.ucDid.updating": "{v} に更新中",
    "set.ui.ucDid.failed": "{v} に更新できませんでした",
    "set.ui.ucDid.skipped": "スキップ",
    "set.ui.ucDid.current": "最新のバージョンです",
    "set.server.crash_loop": "再起動ガード",
    "set.server.crash_loop.d":
      "__DEN_TITLE__ の Web アプリが下の分数のうちにこの回数、正常に終了せずに止まると、次の起動は応答する前に待ちます。待ち時間は毎回延び、ベルで知らせます。__DEN_CLI__ config web.crash_loop_restarts=5",
    "set.server.crash_loop_minutes": "再起動ガードの時間枠(分)",
    "set.server.crash_loop_minutes.d":
      "上の、正常に終了しなかった回数を数える分数です。__DEN_CLI__ config web.crash_loop_minutes=10",
    "set.server.lookup_first": "プロセス検索の待ち時間",
    "set.server.lookup_first.d":
      "接続を持っているプロセスをシステムに問い合わせるとき (lsof、ps)、__DEN_TITLE__ が最初の試行で待つ時間です。エージェント自身の呼び出しはこの方法で特定されます。__DEN_CLI__ config process_lookup.first_seconds=5",
    "set.server.lookup_retry": "プロセス検索の再試行の待ち時間",
    "set.server.lookup_retry.d":
      "最初の試行が時間切れになったときに、2 回目の試行が待つ時間です。混み合ったマシンでは応答が遅れることがあります。__DEN_CLI__ config process_lookup.retry_seconds=20",
    "set.server.menu_load_timeout": "プロジェクトメニューの読み込み待ち時間",
    "set.server.menu_load_timeout.d":
      "各ページの上部バーがプロジェクトメニューの読み込みを待つ時間。過ぎると失敗として扱い、もう一度試します。遅い接続や止まった接続でも、再読み込みするまでメニューが隠れることはありません。__DEN_CLI__ config web.menu_load_timeout_ms=8000",
    "set.server.address_check_timeout": "アドレス確認の待ち時間",
    "set.server.address_check_timeout.d":
      "アドレスがこの __DEN_TITLE__ に届くか確認するとき、表示したり開いたりする前に __DEN_TITLE__ が応答を待つ時間。__DEN_CLI__ config web.address_check_timeout_seconds=5",
    "set.server.address_check_retries": "アドレス確認の再試行",
    "set.server.address_check_retries.d":
      "時間内に応答しなかったアドレスに __DEN_TITLE__ がもう一度尋ねる回数。__DEN_CLI__ config web.address_check_retries=2",
    "set.server.address_check_cache": "アドレス確認の保持時間",
    "set.server.address_check_cache.d":
      "ページのバナーと Edge が __DEN_TITLE__ のアドレスの前回の確認を使い回す時間。0 は読むたびに確認します。__DEN_CLI__ config web.address_check_cache_seconds=60",
    "set.server.address_check_drop_after":
      "サインインが戻るまでのアドレス失敗回数",
    "set.server.address_unknown_keep": "確認が判断できない間アドレスを保つ時間",
    "set.server.address_unknown_keep.d":
      "__DEN_TITLE__ の https アドレスが確認された後、判断できない確認（時間内に応答なし）がサインインをそこに保つ時間。最後の応答から数えます。過ぎると失敗として扱い、サインインはこのマシン自身の名前に戻ります。短くしてください。__DEN_CLI__ config web.address_unknown_keep_seconds=300",
    "set.server.address_check_drop_after.d":
      "__DEN_TITLE__ の https アドレスが確認されると、サインインはそこだけに置かれます。そのアドレスで別のものが応答するか何も応答しない確認が何回続いたら、このマシン自身の名前でサインインが再び使えるようになるか。判断できない確認は無視します。__DEN_CLI__ config web.address_check_drop_after=2",
    "set.server.bridge_listen": "Docker ブリッジ (edge 用)",
    "set.server.bridge_listen.d":
      "Linux のみ。ここに edge がある場合、__DEN_TITLE__ は Docker ブリッジのアドレスでも待ち受けます。edge はそこからこのマシンに届きます。オフ: 127.0.0.1 のみで、edge から __DEN_TITLE__ に届きません。次の起動から反映されます。__DEN_CLI__ config web.bridge_listen=off",
    "set.server.bridge_listen.o.auto": "自動",
    "set.server.bridge_listen.o.off": "オフ",
    "set.server.bridge_probe": "Docker ブリッジの確認 (秒)",
    "set.server.bridge_probe.d":
      "起動時に Docker がブリッジのアドレスを返すまで __DEN_TITLE__ が待つ時間です。起動を遅らせることはありません。__DEN_CLI__ config web.bridge_probe_seconds=10",
    "set.server.owner_name_timeout": "起動時の GitHub の名前の確認 (秒)",
    "set.server.owner_name_timeout.d":
      "まだ名前がないとき、起動時に __DEN_TITLE__ がオーナーの公開 GitHub プロフィールから名前を待つ時間です。起動を遅らせることはありません。__DEN_CLI__ config web.owner_name_timeout_seconds=10",
    "set.server.github_watch_interval": "GitHub の監視: 最初の間隔 (秒)",
    "set.server.github_watch_interval.d":
      "__DEN_TITLE__ のひとつの GitHub 監視が、エージェントの監視するプルリクエストと実行を確認する間隔です。変化がない間は倍になり、変化があると最初に戻ります。",
    "set.server.github_watch_max_interval": "GitHub の監視: 最長の間隔 (秒)",
    "set.server.github_watch_max_interval.d":
      "変化がない間、GitHub の監視が確認と確認の間に待つ最長の時間です。__DEN_CLI__ config github.watch_max_interval_seconds=300",
    "set.server.github_api_budget_floor":
      "GitHub の監視: 残しておく API 呼び出し数",
    "set.server.github_api_budget_floor.d":
      "この 1 時間に残る GitHub API の呼び出しがこの数を下回ると、GitHub の監視は GitHub のリセットまで何も問い合わせず、新しい監視を断り、リセットの時刻を伝えます。__DEN_CLI__ config github.api_budget_floor=500",
    "set.server.github_watches_max": "GitHub の監視: 同時に監視する数",
    "set.server.github_watches_max.d":
      "ここにいるすべてのエージェントを合わせて、GitHub の監視が同時に監視するプルリクエストと実行の最小の数です。GitHub API の残りに余裕があれば、もっと監視します。それを超える新しい監視は順番待ちになり、ほかの監視が終わると始まります。__DEN_CLI__ config github.watches_max=50",
    "set.server.github_watch_stale": "GitHub の監視: 進展のない時間 (分)",
    "set.server.github_watch_stale.d":
      "この分数のあいだ進展のない監視は終わり、その理由をエージェントに伝えます。待機中または実行中のチェックは進展と数えますが、何も変わらないままこの4倍の時間が過ぎると終わります。この上限は監視間隔の2倍より短くなりません。プルリクエストがマージまたはクローズされたとき、または新しいプッシュで head が置き換わったときも、監視は終わります。__DEN_CLI__ config github.watch_stale_minutes=60",
    "set.server.github_watch_max_open": "GitHub の監視: 最長の時間 (時間)",
    "set.server.github_watch_max_open.d":
      "この時間を超えて開いている監視は、チェックの状態にかかわらず終わり、その理由をエージェントに伝えます。結果を報告しないチェックを捕まえるためです。__DEN_CLI__ config github.watch_max_open_hours=24",
    "set.server.github_rerun_look": "GitHub の監視: 再実行を確かめる間隔 (分)",
    "set.server.github_rerun_look.d":
      "実行の結果を伝えてから 1 時間、GitHub の監視はこの間隔で再実行がないかを確かめ、再実行があれば監視をもう一度開きます。確かめる回数が少ないほど、GitHub の 1 時間あたりの残りを使いません。__DEN_CLI__ config github.rerun_look_minutes=5",
    "set.server.github_retell":
      "GitHub の監視: 結果をもう一度伝えるまでの時間 (分)",
    "set.server.github_retell.d":
      "終わった監視のプルリクエストに、この分数のあいだ新しいプッシュもコメントもなければ、Den はその結果をエージェントにもう一度伝えます。ファイルの監視も同じ時間のあとにもう一度伝えます。__DEN_CLI__ config github.watch_retell_minutes=15",
    "set.server.github_retell_tries":
      "GitHub の監視: 再通知をやめるまでの試行回数",
    "set.server.github_retell_tries.d":
      "結果をもう一度伝える前に、Den はプルリクエストが動いたかを GitHub に確かめます。GitHub が答えないときは、監視の間隔のあとにもう一度試し、そのたびに待ち時間を倍にして、この回数で止めます。GitHub の API の残りが Den の下限を下回っているあいだは問い合わせません。__DEN_CLI__ config github.watch_retell_tries=5",
    "set.server.ready_probe": "起動確認の待ち時間 (秒)",
    "set.server.ready_probe.d":
      "__DEN_TITLE__ が動いているかの確認 1 回が応答を待つ時間です。忙しいマシンは応答が遅れますが、遅い応答も数えます。__DEN_CLI__ config web.ready_probe_seconds=10",
    "set.server.tools_probe": "Den ツールによるこのインストールの確認 (秒)",
    "set.server.tools_probe.d":
      "エージェントの Den ツールが、__DEN_TITLE__ がこのインストールだと答えるのを待つ時間です。これを過ぎると呼び出しは拒否されます。忙しい __DEN_TITLE__ は遅れて答えますが、遅れた答えも有効です。次の呼び出しで再び確認します。__DEN_CLI__ config web.tools_probe_seconds=30",
    "set.server.start_wait": "起動の待ち時間 (秒)",
    "set.server.start_wait.d":
      "__DEN_TITLE__ を起動したとき、準備完了を待つ時間です。これを過ぎると起動しなかったと伝えます。起動に失敗したときはすぐに待つのをやめます。",
    "set.server.gate_cpu": "このマシンで同時に動かす単体テスト",
    "set.server.gate_cpu.d":
      "このマシンを共有する単体テスト実行の数です。単体テストとブラウザーテストは別々の列で待ちます。ここにあるすべてのインストールとリポジトリが同じ待ち行列を使います。",
    "set.server.gate_cpu_beside": "ブラウザーテストと並んで動かす単体テスト",
    "set.server.gate_cpu_beside.d":
      "ブラウザーテストの実行中に、このマシンで同時に動かせる単体テストの数です。同時に動かす単体テストの数を超えることはありません。0 ではブラウザーテストは単独で動きます。テスト用マシンで動くブラウザーテストは数えません。__DEN_CLI__ gate settings --cpu-slots-beside-browser 2",
    "set.server.gate_cpu_beside_release":
      "リリース用ブラウザーテストと並んで動かす単体テスト",
    "set.server.gate_cpu_beside_release.d":
      "リリース優先のブラウザーテストの実行中に、このマシンで同時に動かせる単体テストの数です。0 (既定) ではリリース用の実行は単独で動き、ほかの実行がそのチェックを遅くしません。ほかのブラウザーテストは上の設定に従います。__DEN_CLI__ gate settings --cpu-slots-beside-release-browser 0",
    "set.server.gate_load_hold_per_core":
      "コアあたりこの負荷を超えたら新しい単体テストを待たせる",
    "set.server.gate_load_hold_per_core.d":
      "このマシンの 5 分間の平均負荷がコア数のこの倍数を超えている間、新しい単体テストは待ちます。ただし待つのは別の単体テストが動いている間だけで、動いているものがなければ負荷にかかわらず次が始まります。リリース用の実行とすでに動いている実行は待ちません。各単体テストにはコアの割り当て分も伝えます。0 で待たせません。",
    "set.server.gate_memory_free_min_percent":
      "空きメモリがこの割合 (%) を下回ったらこのマシンの新しい実行を待たせる",
    "set.server.gate_memory_free_min_percent.d":
      "このマシンの空きメモリがこの割合を下回っている間、新しいテスト (単体テストとブラウザーテスト、リリース用も含む) は待ちます。ただし待つのはこのマシンで別の実行が動いている間だけで、動いているものがなければ次が始まります。テスト用マシンは引き続き実行を受け付けます。0 で待たせません。__DEN_CLI__ gate settings --memory-free-min-percent 10",
    "set.server.gate_swap_hold_gb":
      "スワップ使用量がこの値 (GB) を超えたらこのマシンの新しい実行を待たせる",
    "set.server.gate_swap_hold_gb.d":
      "このマシンのスワップ使用量がこの GB を超え、かつ負荷がかかっている間（スワップが増え続けている、または空きメモリが下限未満）、新しいテストは待ちます。待つのはこのマシンで別の実行が動いている間だけです。リリース実行はこの待ちを通過します。テスト用マシンは引き続き実行を受け付けます。0 で待たせません。__DEN_CLI__ gate settings --swap-hold-gb 8",
    "set.server.gate_swap_grow_gb": "負荷とみなすスワップの増加量 (GB)",
    "set.server.gate_swap_grow_gb.d":
      "上限を超えたスワップは、下の期間内にこの GB より多く増えた場合にだけ、このマシンの新しい実行を待たせます。高いまま変わらないスワップでは待たせません。0 なら増加では待たせません。__DEN_CLI__ gate settings --swap-grow-gb 2",
    "set.server.gate_swap_grow_window_seconds":
      "スワップの増加を測る期間（秒）",
    "set.server.gate_swap_grow_window_seconds.d":
      "どこまでさかのぼってスワップの増加を測るか。__DEN_CLI__ gate settings --swap-grow-window-seconds 300",
    "set.server.gate_memory_reading_keep_seconds":
      "メモリの読み取りに失敗したとき、最後の値を保つ時間（秒）",
    "set.server.gate_memory_reading_keep_seconds.d":
      "空きメモリやスワップを読み取れないとき、最後の正しい値をこの秒数だけ使います。その後は不明となり、不明な値は、ここで別の実行が進んでいる間、新しい実行を待たせます。0 ですぐに待たせます。__DEN_CLI__ gate settings --memory-reading-keep-seconds 30",
    "set.server.gate_lock_wait_seconds":
      "テスト待ち行列のロックを待つ時間（秒）",
    "set.server.gate_lock_wait_seconds.d":
      "別の実行がロックを手放すのを 1 回の試行で待つ時間です。待ち行列の実行は順番を保ったまま再試行し、それ以外にはロックが使用中であることを伝えます。 __DEN_CLI__ gate settings --lock-wait-seconds 10",
    "set.server.gate_vm_memory_share":
      "仮想マシンがメモリのこの割合を超えて予約したら警告する",
    "set.server.gate_vm_memory_share.d":
      "動いている仮想マシン (OrbStack のマシン、Docker の仮想マシン) が予約したメモリの合計が、このマシンの RAM のこの割合を超えると doctor が警告します。1 は全量で、1 未満にすると早めに警告します。__DEN_CLI__ gate settings --vm-memory-share 1",
    "set.server.gate_cpu_hold_load":
      "リリース用ブラウザーテスト中に単体テストを待たせるマシン負荷",
    "set.server.gate_cpu_hold_load.d":
      "このマシンの 5 分間の平均負荷がこの値以上で、リリース優先のブラウザーテストがブラウザー枠を使っている間、単体テストは待ちます。すでに動いている実行は止めません。既定はコア数 × 4 / 3 です。0 でオフになります。__DEN_CLI__ gate settings --cpu-hold-load 24",
    "set.server.gate_max_start_load": "テストを開始しないマシン負荷",
    "set.server.gate_max_start_load.d":
      "このマシンの 5 分間の平均負荷がこの値以上の間 (コアごとではなく合計)、枠を得たテストはコマンドを始める前に待ち、その理由を表示します。マシンが止まる負荷より下に保ちます。既定はコア数 × 1.5 です。0 でオフになります。__DEN_CLI__ gate settings --max-start-load 27",
    "set.server.gate_max_start_wait_minutes": "負荷を待つ分数",
    "set.server.gate_max_start_wait_minutes.d":
      "負荷で待っているテストは、この分数が過ぎると開始し、混雑したマシンで始まったことを記録します。既定は 10 です。0 にすると負荷が下がるまで待ちます。__DEN_CLI__ gate settings --max-start-wait-minutes 10",
    "set.server.gate_reap_grace_seconds":
      "残ったプロセスを強制終了するまでの秒数",
    "set.server.gate_reap_grace_seconds.d":
      "テストが終わったとき、またはそのフォルダーが削除されたとき、まだ動いている起動したプロセスに停止を求め、この秒数後に強制終了します。テストの外のものには触れません。既定は 10 です。__DEN_CLI__ gate settings --reap-grace-seconds 10",
    "set.server.gate_local_browser": "このマシンで同時に動かすブラウザーテスト",
    "set.server.gate_local_browser.d":
      "このマシンで同時に動かせるブラウザーテスト実行の数です。それぞれ専用のコンテナーで動きます。テスト用マシンで動くブラウザーテストは数えません。1 では 1 つずつ動きます。__DEN_CLI__ gate settings --local-browser-slots 1",
    "set.server.gate_overrun_bell":
      "見込みの何倍を過ぎたらテスト枠をベルに出すか",
    "set.server.gate_overrun_bell.d":
      "見込みのこの倍数より長く使われているテスト枠は、ベルの「対応が必要」に「終了」付きで出ます。エージェントが使っている場合は、Den がそのエージェントに一度だけ解放するよう伝えます。2: 見込みの 2 倍。__DEN_CLI__ gate settings --overrun-bell-multiple 2",
    "set.server.gate_overrun": "見込みを過ぎたテストに印を付けるまで (分)",
    "set.server.gate_overrun.d":
      "見込みをこの時間過ぎても続くテスト実行は、テストの待ち行列とエージェント画面で印が付きます。止められることはありません。",
    "set.server.gate_remote_renew": "CI ランナーがスロットを更新する間隔 (秒)",
    "set.server.gate_remote_renew.d":
      "ランナー VM の CI ジョブは、この間隔で更新してゲートスロットを保ちます (頼んだときに数を伝えます)。__DEN_CLI__ gate settings --remote-renew-seconds 30",
    "set.server.gate_remote_lapse": "CI ランナーのスロットを取り戻すまで (秒)",
    "set.server.gate_remote_lapse.d":
      "この時間スロットを更新しなかった CI ランナーはスロットを失い、次の順番が始まります。更新間隔の 2 倍以上です。__DEN_CLI__ gate settings --remote-lapse-seconds 120",
    "set.server.gate_remote_slots":
      "1 つの CI ランナーが同時に持てるゲートスロット",
    "set.server.gate_remote_slots.d":
      "使用中と待機中の合計です。超えた依頼は理由を添えて断られ、ランナーが 1 つ返すまで続きます。__DEN_CLI__ gate settings --remote-max-slots 4",
    "set.server.gate_remote_asks": "1 つの CI ランナーが同時に待てる依頼",
    "set.server.gate_remote_asks.d":
      "まだ返事を待っているスロットの依頼です。超えた依頼は理由を添えて断られ、1 つが返事を受けるまで続きます。__DEN_CLI__ gate settings --remote-max-asks 4",
    "set.server.gate_priority_max":
      "種類ごとに同時に順番を飛ばせるリリース実行",
    "set.server.gate_priority_max.d":
      "人が待っていて、リリース優先の印が付いたリリース実行は、同じ種類の待機中の実行より先に進みます。実行中のものを止めることはありません。2 つ目は 1 つ目の後ろで待ちます。0 でオフになります。__DEN_CLI__ gate settings --priority-max 1",
    "set.server.gate_priority_pass":
      "この時間待った印付きのリリース実行は追い越されない（分）",
    "set.server.gate_priority_pass.d":
      "優先されたリリース実行は、同じ種類の他のすべての待機中の実行より先に進みます。リリース優先の印が付いた実行どうしでは、この時間待っているものは追い越しません。0 では他の印付きの実行を追い越しません。__DEN_CLI__ gate settings --priority-pass-limit-minutes 0",
    "set.server.gate_release_pass_other":
      "待機中のリリース実行が、先に頼まれた別の種類の実行を追い越せる待ち時間の上限（分）",
    "set.server.gate_release_pass_other.d":
      "優先されたリリース実行が待っている間、先に頼まれた別の種類（cpu またはブラウザー）の実行は、その実行が必要とする枠では始まりません。この時間より長く待っているものは始まります。実行中のものは止めません。0 ではどれも追い越しません。__DEN_CLI__ gate settings --release-pass-other-kind-minutes 30",
    "set.server.gate_priority_agents":
      "エージェントもリリースの優先を依頼できる",
    "set.server.gate_priority_agents.d":
      "オンなら、あなたが報告した問題のリリース実行をエージェントが優先にできます。オフなら、あなただけができます。追い越しはすべて、誰がなぜ行ったかとともにスロットの記録に残ります。__DEN_CLI__ gate settings --priority-agents 1",
    "set.server.gate_priority_runners":
      "CI ランナーもリリースの優先を依頼できる",
    "set.server.gate_priority_runners.d":
      "オンなら、ランナートークンを持つ CI ジョブが理由を添えて実行をリリース実行として優先にできます。オフなら、その依頼は断られ、通常の列で待ちます。追い越しはすべて、ランナーと理由とともにスロットの記録に残ります。__DEN_CLI__ gate settings --priority-runners 1",
    "set.server.gate_browser_container": "ブラウザ実行にはコンテナが必要",
    "set.server.gate_browser_container.d":
      "オンなら、このマシンでのブラウザーテストは、ブラウザーがどのコンテナで動くかを示すか、自分でコンテナを起動する必要があります。示さない実行は断られるので、この Mac 自体でブラウザーを起動するテストはありません。macOS では既定でオン、それ以外ではオフです。",
    "set.server.gate_claim": "エージェントのゲート枠: 受け取るまでの分数",
    "set.server.gate_claim.d":
      "エージェントが待っていた枠が割り当てられると、Den がエージェントに伝えます。この時間内に受け取らなければ、枠は次に回り、エージェントは列に戻ります。__DEN_CLI__ gate settings --claim-minutes 3",
    "set.server.gate_mcp_renew": "エージェントのゲート枠: 更新の間隔（分）",
    "set.server.gate_mcp_renew.d":
      "枠を持つエージェントに、作業中にどれくらいの間隔で更新するよう伝えるか。__DEN_CLI__ gate settings --mcp-renew-minutes 5",
    "set.server.gate_mcp_lapse":
      "エージェントのゲート枠: 更新なしで失効するまで（分）",
    "set.server.gate_mcp_lapse.d":
      "エージェントが持つ枠がこの時間更新されず、見積もりと猶予を過ぎると、次に回ります。ベルで知らせます。__DEN_CLI__ gate settings --mcp-lapse-minutes 15",
    "set.server.gate_mcp_grace":
      "エージェントのゲート枠: 見積もり後の猶予（分）",
    "set.server.gate_mcp_grace.d":
      "更新されない枠も、見積もりをこの時間過ぎるまでは保持されます。__DEN_CLI__ gate settings --mcp-grace-minutes 15",
    "set.server.gate_waiter_return":
      "待っているテスト実行が終わったあと順番を保つ時間（分）",
    "set.server.gate_waiter_return.d":
      "待っているテスト実行が順番を手放さずに終わったとき（再起動や、ウィンドウを閉じたとき）、列の順番をこの時間保ちます。もう一度実行すると、その順番に戻ります。過ぎると順番は手放され、次に頼んだときにそのことを伝えます。0: すぐに手放す。__DEN_CLI__ gate settings --waiter-return-minutes 10",
    "set.server.gate_holder_silent":
      "停止した保持者の無出力の実行を終了するまでの時間（分）",
    "set.server.gate_holder_silent.d":
      "エージェントが停止中またはダイアログ待ちで、実行が見積もりの2倍を過ぎ、この時間出力がなければ枠を失います。Den がコマンドを止め、次の実行が始まります。__DEN_CLI__ gate settings --holder-silent-minutes 10",
    "bell.m.gateGivenBack":
      "Den が {name} の {kind} ゲート枠「{label}」を終了しました: 保持者が停止し、実行が超過しました。",
    "set.server.gate_class_order": "順番のクラス(高い順)",
    "set.server.gate_class_order.d":
      "カンマ区切りで、たとえば release, lane, other。高いクラスの待機中の実行が先に始まり、同じクラスの中では先着順です。順番を持っている実行は止まりません。空なら全員が先着順です。__DEN_CLI__ gate settings --class-order release,lane,other",
    "set.server.gate_class_map": "プロジェクトごとの順番のクラス",
    "set.server.gate_class_map.d":
      "カンマ区切りで <プロジェクト>=<クラス>、label:<パターン>=<クラス>(* は任意の文字列)、その他のプロジェクトには *=<クラス>。* がなければ最後のクラスです。__DEN_CLI__ gate settings --class-map den=lane,label:release*=release,*=other",
    "set.server.gate_class_windows": "順番のクラスの時間帯",
    "set.server.gate_class_windows.d":
      "カンマ区切りで <クラス>=HH:MM-HH:MM/<分>、このマシンの時刻です。時間帯の外では、そのクラスで見込みがその分数以上の実行は、より高いクラスの実行が順番を持つか待つ間は待ちます。それがなければすぐに始まります。__DEN_CLI__ gate settings --class-windows other=22:00-06:00/30",
    "set.server.gate_runners": "CI ランナーのトークン",
    "set.server.gate_runners.d":
      "ランナー VM の CI ジョブが、このマシンのゲートスロットを頼み、更新し、返すためのトークンです。それ以外はできません。エージェントが頼み、あなたが許可します。ここで取り消せます。",
    "set.server.gate_boxes": "テストマシン",
    "set.server.gate_boxes.d":
      "ブラウザテストを実行する他のマシンです。それぞれに自分のブラウザスロットがあります。マシンを使えるブラウザ実行は、ここかマシンのうち先に空いたスロットを取ります。保留ファイルがあるマシンは新しい実行を取りません。応答のないマシンは飛ばし、待ちません。時間帯を決めたマシンは、このマシンの時刻でその時間帯にだけ実行を取ります。時間帯外やオフのとき、Den はそのマシンに一切接続しません。すでに動いている実行は最後まで続きます。__DEN_CLI__ gate box add <name> --ssh login@host --slots 1",
    "set.server.gate_box_check": "テストマシンの確認の待ち時間 (秒)",
    "set.server.gate_box_check.d":
      "テストマシンにスロットを渡す直前に、Den がその応答を待つ時間です。応答がなければ、そのマシンは飛ばします。__DEN_CLI__ gate settings --box-check-timeout-seconds 8",
    "set.server.gate_box_recheck": "飛ばしたテストマシンを再確認するまで (秒)",
    "set.server.gate_runner_entries": "CI ランナーのエントリ",
    "set.server.gate_runner_entries.d":
      "どのリポジトリの CI ジョブをどのテストマシンで実行できるかです。ジョブが求めるランナーのラベル、振り分けるリポジトリ変数、同時に実行する数、マシンの重いスロットを取るか、責任者を決めます。今は設定だけで、Den はまだランナーを起動しません。エージェントが追加を頼み、あなたが許可します。__DEN_CLI__ gate runner add <owner/repo> --box <name> --labels self-hosted --routing-variable CI_RUNNER --owner <who>",
    "set.server.gate_box_recheck.d":
      "保留中か応答のなかったマシンはこの時間飛ばし、その後そのマシンのスロットが求められたときに再確認します。タイマーでは確認しません。__DEN_CLI__ gate settings --box-recheck-seconds 30",
    "set.server.gate_box_default": "ブラウザテストの行き先",
    "set.server.gate_box_default.d":
      "マシンを指定しないブラウザーテストの行き先です。ここかテストマシン: ここかテストマシンのうち、先に空いたブラウザー枠。テストマシンで受けられない実行はここに残り、その理由を表示します。ここだけ: これまでどおりで、指定したときだけテストマシンに行きます。",
    "set.server.gate_box_default.any": "ここかテストマシン",
    "set.server.gate_box_default.local": "ここだけ",
    "set.server.gate_host_only": "ここに残すブラウザテスト",
    "set.server.gate_host_only.d":
      "カンマ区切りで <プロジェクト>、label:<パターン>(* は任意の文字列)。これらのブラウザテストはテストマシンに行きません。たとえばレイアウトのテストや macOS の WebKit。空なら、なしです。__DEN_CLI__ gate settings --browser-host-only den,label:*webkit*",
    "set.server.gate_route_agents": "エージェントの重い実行を順番待ちに通す",
    "set.server.gate_route_agents.d":
      "オンなら、エージェントの単独のテスト、型チェック、ブラウザテストはほかと同じく順番待ちの枠を使います。オフなら、そのまま実行して下で数えます。__DEN_CLI__ gate settings --route-agents 1",
    "set.server.gate_throwaway_sweep": "使い捨てのテスト用コンテナを削除する",
    "set.server.gate_throwaway_sweep.d":
      "オンなら、順番待ちの実行が終わった使い捨てのテスト用コンテナを Den が削除し、使われていない保持中のコンテナを止めます。オフなら、Den はそのために docker を実行しません。手で削除するまで残り、Doctor はこの片付けがオフだと表示します。__DEN_CLI__ gate settings --throwaway-sweep 1",
    "set.server.gate_route_commands": "順番待ちに通すプログラム",
    "set.server.gate_route_commands.d":
      'カンマ区切りのプログラム名、または npm test と npm run test*(* は任意の末尾)。空なら jest, vitest, tsc, playwright, npm test, npm run test*, eslint, npm run typecheck, npm run lint*、node --test（Node のテストランナー）。__DEN_CLI__ gate settings --route-commands "jest, vitest"',
    "set.server.gate_outside": "今日、順番待ちの外で実行されたもの",
    "set.server.gate_outside.d":
      "今日、順番待ちの枠を使わなかったエージェントのテスト、型チェック、ブラウザテスト。複数の部分からなるコマンドか、順番待ちに通す設定がオフの場合です。記録するのはプログラムとエージェントだけで、引数は記録しません。",
    "set.ui.saNone": "未起動です。動くまで新しいバージョンを扱うものはありません。",
    "set.ui.saRunning": "動いています。",
    "set.ui.saStopped": "停止しています。",
    "set.ui.saStart": "起動",
    "set.ui.saOpen": "開く",
    "set.ui.outsideNone": "今日はありません。",
    "set.ui.outsideRuns": "{n} 回",
    "set.ui.outsideFailed": "順番待ちの記録を読めませんでした。",
    "set.server.crash_loop_wait": "再起動ガードの最長の待ち時間",
    "set.server.crash_loop_wait.d":
      "次の起動が待つ最長の時間です。0 なら待ちません。__DEN_CLI__ config web.crash_loop_max_wait_seconds=300",
    "set.server.report_screenshot_days": "報告のスクリーンショットの保存期間",
    "set.server.report_screenshot_days.d":
      "ここから送った報告のマスク済みスクリーンショットを __DEN_TITLE__ が保存する日数です。あなたとこのインストール自身のエージェントが読めます。過ぎると削除されます。",
    "set.server.server_log_max": "警告ログの最大サイズ",
    "set.server.server_log_max.d":
      "__DEN_TITLE__ がサービスとして動いている間、警告はログファイルにも残るので、再起動後も確認できます。このサイズに達すると、古いファイルを 1 つだけ残して新しく書き始めます。",
    "set.server.slow_request_ms": "遅いリクエストを記録するまでの時間",
    "set.server.slow_request_ms.d":
      "リクエストがこれより長くかかると、__DEN_TITLE__ のログにそのルート、依頼元、かかった時間を 1 行で書きます。アドレス、クエリ、ヘッダー、本文は書きません。__DEN_CLI__ config server_log.slow_request_ms=3000",
    "set.server.event_loop_lag_ms": "停止を記録するまでの時間",
    "set.server.event_loop_lag_ms.d":
      "__DEN_TITLE__ が忙しく、これより長く他の処理を何も実行しないと、その時間をログに 1 行で書きます。__DEN_CLI__ config server_log.event_loop_lag_ms=1000",
    "set.server.report_screenshot_max":
      "報告のスクリーンショットの最大サイズ（保存）",
    "set.server.report_screenshot_max.d":
      "__DEN_TITLE__ が報告と一緒に保存するマスク済みスクリーンショットの最大サイズです。これより大きいものは、何も送る前に断られます。__DEN_CLI__ config reports.screenshot_max_mb=8",
    "set.server.report_screenshot_hub_max":
      "報告のスクリーンショットの最大サイズ（Hub へ送信）",
    "set.server.report_screenshot_hub_max.d":
      "__DEN_TITLE__ が Hub に送るマスク済みスクリーンショットの最大サイズです。これより大きいものもここには保存され、報告は送られます。__DEN_CLI__ config reports.hub_screenshot_max_mb=6",
    "set.server.report_screenshot_hub_wait":
      "報告のスクリーンショット、Hub を待つ時間",
    "set.server.report_screenshot_hub_wait.d":
      "__DEN_TITLE__ が報告のスクリーンショットを Hub が受け取るのを待つ時間です。過ぎるとスクリーンショットはここに保存され、報告はすでに送られています。__DEN_CLI__ config reports.hub_timeout_seconds=10",
    "set.server.report_visibility_cache":
      "報告：リポジトリの公開範囲を保持する時間",
    "set.server.report_visibility_cache.d":
      "各報告先リポジトリが公開か非公開かを __DEN_TITLE__ が覚えておく時間です。これを過ぎると、GitHub にもう一度確認します。__DEN_CLI__ config feedback.visibility_cache_hours=24",
    "set.server.report_visibility_wait": "報告：リポジトリの公開範囲の待ち時間",
    "set.server.report_visibility_wait.d":
      "リポジトリが公開か非公開かを GitHub が答えるまで、報告が待つ時間です。これを過ぎると「不明」と表示し（注意書きは残ります）、答えは次に開いたときに表示されます。__DEN_CLI__ config feedback.visibility_timeout_seconds=3",
    "set.server.report_visibility_retry": "報告：リポジトリの公開範囲の再確認",
    "set.server.report_visibility_retry.d":
      "リポジトリが公開か非公開かを GitHub が答えなかったとき、報告がもう一度確認するまでの時間です。0 なら開くたびに確認します。__DEN_CLI__ config feedback.visibility_retry_seconds=60",
    "set.agents.pane_reconnect": "ターミナルの再接続の試行回数",
    "set.agents.pane_reconnect.d":
      "接続が切れたターミナルは、待ち時間を延ばしながら自動で再接続します。下の時間内にこの回数失敗すると止まり、「再接続」を表示します。__DEN_CLI__ config panes.reconnect_max_failures=20",
    "set.agents.pane_reconnect_window": "ターミナルの再接続の時間枠",
    "set.agents.pane_reconnect_window.d":
      "上の失敗回数を数える時間です。__DEN_CLI__ config panes.reconnect_window_seconds=300",
    "set.agents.pane_reconnect_wait": "試行の間の最長の待ち時間",
    "set.agents.pane_reconnect_wait.d":
      "最初の試行は 1 秒待ち、待ち時間は毎回倍になり、この値までです。__DEN_CLI__ config panes.reconnect_max_seconds=30",
    "set.agents.shell_path_wait": "シェルの PATH の待ち時間",
    "set.agents.shell_path_wait.d":
      "エージェントのツールを探すとき、プログラムの場所をシェルが答えるのを __DEN_TITLE__ が待つ時間です。起動ファイルも含め、新しいシェルと同じ内容です。これを過ぎると、通常の場所を探します。",
    "set.agents.draft_hold_max": "下書き中の保留から通知まで",
    "set.agents.draft_hold_max.d":
      "エージェントのターミナルに未送信のメッセージを入力している間、__DEN_TITLE__ はそこへ入力する予定のものを保留し、あなたの下書きを送信することはありません。この時間を過ぎると、ベルが待機中のメッセージを知らせます。__DEN_CLI__ config agents.draft_hold_max_minutes=30",
    "set.agents.list_host_wait": "ターミナルホストの待ち時間",
    "set.agents.list_host_wait.d":
      "エージェント一覧がターミナルホストを待つ時間です。これを過ぎると、一覧は接続できなかったことを表示して再試行します。__DEN_CLI__ config agents_list.host_timeout_seconds=10",
    "set.agents.max_subagents": "同時に動かせるサブエージェント数",
    "set.agents.max_subagents.d":
      "このマシンのエージェント全体で、同時に動かせるサブエージェントの数です。これを超える開始は拒否され、エージェントにはこの設定の名前が伝えられます。未設定なら「同時に動かせるエージェント数」の2倍です。__DEN_CLI__ config agents.max_subagents=8",
    "set.agents.subagents_respect_load_hold":
      "負荷が高いときは新しいサブエージェントを止める",
    "set.agents.subagents_respect_load_hold.d":
      "オンの場合、マシンの負荷がエージェントの負荷上限を超えている間は新しいサブエージェントが拒否され、エージェントにはこの設定の名前が伝えられます。オフの場合、負荷に関係なくサブエージェントが開始します。__DEN_CLI__ config agents.subagents_respect_load_hold=true",
    "set.agents.restart_after_update": "更新後にエージェントを再起動",
    "set.agents.restart_after_update.d":
      "オンの場合、Den が自身を更新した後、古い Den のツールのままの各エージェントは、待機状態になると再起動します。会話は保たれ、ターンは中断されません。再起動したエージェントはベルに表示されます。オフの場合は、エージェントのページで自分で再起動してください。",
    "set.agents.handoff_queue_minutes": "引き継ぎ待ちの時間",
    "set.agents.handoff_queue_minutes.d":
      "エージェントの応答中に頼んだ引き継ぎや再起動が、ターンの終わりを待つ時間です。過ぎると取り消され、ベルで知らせます。__DEN_CLI__ config agents.handoff_queue_minutes=30",
    "set.agents.skill_packs": "スキルパック",
    "set.agents.skill_packs.d":
      "Den がエージェントに与えるスキルパック。それぞれ固定したバージョンで Den に同梱され、ダウンロードはしません。__DEN_CLI__ config skill_packs.on=false",
    "set.agents.skill_packs.pstack": "pstack",
    "set.agents.skill_packs.pstack.d":
      "コーディングエージェント向けのオープンソースのスキル。Den のエージェントに渡すものを選びます。__DEN_CLI__ config skill_packs",
    "set.ui.skillPackOn": "オン",
    "set.ui.skillPackLicence": "ライセンス",
    "set.ui.skillPackPin": "固定コミット",
    "set.ui.skillPackOnCount": "{n} 個のスキルがオン",
    "set.ui.skillPackCost": "各エージェントの起動に約 {n} トークン追加",
    "set.ui.skillPackSkills": "スキル",
    "set.ui.skillPackAll": "すべて",
    "set.ui.skillPackNone": "なし",
    "set.agents.max_concurrent": "同時に動かせるエージェント数",
    "set.agents.max_concurrent.d":
      "このマシンで同時に動かせるエージェントの数です。通常のターミナルは数に入りません。これを超える起動は拒否され、その旨が表示されます。この値はディストリビューションの値より優先されます。__DEN_CLI__ config agents.max_concurrent=4",
    "set.agents.max_per_project": "プロジェクトごとのエージェント数",
    "set.agents.max_per_project.d":
      "1 つのプロジェクトで同時に動かせるエージェントの数です。0 は「同時に動かせるエージェント数」以外の上限なしです。プロジェクトは自分用にもっと低い値を設定できます。これを超える起動は拒否され、どの上限で止まったかが表示されます。",
    "set.server.edge_server": "共有エッジ",
    "set.server.edge_server.d": "den-edge はこのマシンにあるすべての __DEN_TITLE__ のアドレスを提供します。「動いているとき」: __DEN_TITLE__ はそれを使います。「使わない」: __DEN_TITLE__ は自分のエッジを使います。den-edge の引き継ぎを取り消すときだけ選んでください。保存しても何も再起動しません。引き継ぎを取り消すまで、アドレスは使えますが、スタックは開始も変更もできません。__DEN_TITLE__ のポートは次の再起動で変わることがあります。",
    "set.server.edge_server.o.auto": "動いているとき",
    "set.server.edge_server.o.off": "使わない",
    "set.server.edge_server.find": "エッジ 共有 引き継ぎ den-edge",
    "set.server.edge_publish_addresses": "プロキシのアドレス",
    "set.server.edge_publish_addresses.d":
      "プロキシがポートを公開する IP アドレス（カンマ区切り）。例: 127.0.0.1, 100.64.0.5。IPv6 は角かっこで囲みます: [::1]。このマシンで開くには 127.0.0.1 を残してください。空欄: すべてのアドレス。次にプロキシを起動するときから有効になります。",
    "set.server.sessions_max": "同時に開けるターミナル数",
    "set.server.sessions_max.d":
      "同時に動かせる通常のターミナルの数です。エージェントは数に入りません。これを超える新しいターミナルは断られ、その旨が表示されます。__DEN_CLI__ config sessions.max_concurrent=8",
    "set.server.sessions_close_grace": "ターミナルを閉じるときの猶予",
    "set.server.sessions_close_grace.d":
      "ターミナルを閉じてから、強制的に止めるまでに、ターミナルが終了できる時間です。__DEN_CLI__ config sessions.close_grace_seconds=5",
    "set.server.sessions_size_claim_grace": "ターミナルのサイズの保持",
    "set.server.sessions_size_claim_grace.d":
      "ターミナルのサイズを最後に決めたウィンドウが、接続が切れたあともそのサイズを保つ時間です。短い切断や再読み込みで、サイズがほかのウィンドウに移りません。0 にするとすぐに移ります。__DEN_CLI__ config sessions.size_claim_grace_seconds=30",
    "set.server.sessions_size_leave_grace":
      "ページを閉じたときのターミナルのサイズの保持",
    "set.server.sessions_size_leave_grace.d":
      "ターミナルのサイズを最後に決めたウィンドウが、そのページを閉じたり再読み込みしたりしたあとも、そのサイズを保つ時間です。再読み込みではサイズが保たれ、閉じたページのサイズはほかのウィンドウに移ります。ターミナルのサイズの保持の時間内に戻ると、そのウィンドウはサイズを取り戻します。その間にほかのウィンドウで入力や引き継ぎがあった場合は取り戻しません。0 にするとすぐに移ります。__DEN_CLI__ config sessions.size_leave_grace_seconds=3",
    "set.server.sessions_io_ping": "ターミナルの接続確認",
    "set.server.sessions_io_ping.d":
      "開いている各ターミナルのウィンドウがまだ応答するかを Den が確認する間隔です。確認に応答しなかったウィンドウは次の確認でなくなったものとみなされます。そのため、閉じずに消えたタブ（クラッシュ、スリープ中のノートパソコン、切れたネットワーク）は、この時間の 2 倍以内にターミナルのサイズを保たなくなります。変更後に接続したウィンドウに適用されます。__DEN_CLI__ config sessions.io_ping_seconds=10",
    "set.server.sessions_pty_close": "終了後にターミナルを閉じるまで",
    "set.server.sessions_pty_close.d":
      "ターミナルのプログラムが終了してから、そのターミナルを閉じるまでの時間です。0 ならすぐに閉じます。どちらの場合もスクロールバックは読めます。ターミナルホストが次に起動したときに反映されます。__DEN_CLI__ config sessions.pty_close_seconds=0",
    "set.server.sessions_pty_warn": "ターミナル数の警告",
    "set.server.sessions_pty_warn.d":
      "ターミナルホストが持つターミナルがこの数を超えると、doctor は失敗します。__DEN_CLI__ config sessions.pty_warn_above=400",
    "set.server.sessions_pty_machine": "マシンのターミナル警告（パーセント）",
    "set.server.sessions_pty_machine.d":
      "このマシンで使われているターミナルが上限のこの割合に達すると、doctor は失敗します。__DEN_CLI__ config sessions.pty_machine_warn_percent=90",
    "set.agents.hook_wait": "エージェントのフックの待ち時間",
    "set.agents.hook_wait.d":
      "エージェントのフックが、あなたが必要だと __DEN_TITLE__ に知らせるときや Hub の受信箱を確認するときに、1 回の試行で __DEN_TITLE__ を待つ時間です。混み合ったマシンでは応答が遅れることがあります。エージェントが次に起動したときに反映されます。__DEN_CLI__ config agent_hooks.timeout_seconds=20",
    "set.agents.hook_retries": "エージェントのフックの再試行回数",
    "set.agents.hook_retries.d":
      "__DEN_TITLE__ が時間内に応答しなかったか呼び出しを断ったときに、エージェントのフックがあと何回試すかです。エージェントが次に起動したときに反映されます。__DEN_CLI__ config agent_hooks.retries=2",
    "set.agents.hook_backoff": "エージェントのフックの間隔",
    "set.agents.hook_backoff.d":
      "エージェントのフックが最初の再試行の前に待つ時間です。その後の間隔は毎回倍になります。エージェントが次に起動したときに反映されます。__DEN_CLI__ config agent_hooks.backoff_seconds=1",
    "set.agents.compaction_loop": "圧縮の繰り返し: 回数",
    "set.agents.compaction_loop.d":
      "下の分数のうちにエージェントが自動圧縮をこの回数より多く行うと、ベルが圧縮を繰り返していると知らせます。1 回の繰り返しにつきベルは 1 回です。__DEN_CLI__ config agent_context.compaction_loop_count=3",
    "set.agents.compaction_minutes": "圧縮の繰り返し: 分",
    "set.agents.compaction_minutes.d":
      "上の圧縮回数を数える時間の幅です。__DEN_CLI__ config agent_context.compaction_loop_minutes=10",
    "set.agents.compaction_pause": "圧縮の繰り返しの後は届けるのを止める",
    "set.agents.compaction_pause.d":
      "オン: ベルがエージェントの圧縮の繰り返しを知らせたら、そのエージェントへの新しい配信 (Hub のコメントやお知らせ) は、人がエージェントページで解除するまで待ちます。オフ (既定): いつもどおり届けます。__DEN_CLI__ config agent_context.pause_after_loop=true",
    "set.agents.instruction_share": "指示ファイル: この割合を超えたら警告",
    "set.agents.instruction_share.d":
      "エージェントが起動時に読み込む指示 (そのフォルダーと上位フォルダーのもの) がモデルのコンテキストのこの割合を超えると、その行と Den の状態チェックが警告し、最も大きいものを示します。サイズはバイト数 / 4 トークンで見積もります。",
    "set.agents.context_tokens": "不明なときのコンテキストサイズ",
    "set.agents.context_tokens.d":
      "__DEN_TITLE__ がモデル自身のサイズを知らないときに、上の割合の基準にするコンテキストサイズ (トークン数) です。__DEN_CLI__ config agent_context.context_tokens=200000",
    "set.agents.list_refresh_wait": "エージェント一覧の待ち時間",
    "set.agents.list_refresh_wait.d":
      "エージェントのページが一覧を待つ時間です。これを過ぎると、一覧が古い可能性があることを表示して再試行します。__DEN_CLI__ config agents_list.refresh_timeout_seconds=15",
    "set.server.address": "__DEN_TITLE__ のアドレス",
    "set.server.address.d":
      "ほかの人やデバイスがこの __DEN_TITLE__ を開くアドレスです(例: https://__DEN_CLI__.local.example.com)。「確認して保存」は、まずそのアドレスが応答するか確かめ、応答したときだけ保存します。__DEN_CLI__ web url と同じです。",
    "addr.now": "設定済み: {url}",
    "addr.unset": "未設定です。__DEN_TITLE__ が渡すリンクに必要です。",
    "addr.label": "アドレス",
    "addr.check": "確認して保存",
    "addr.checkW": "{url} が応答するか確認しています",
    "addr.saved": "保存しました: {url} が応答しました。",
    "addr.notSaved": "保存していません。前のアドレスのままです。",
    "addr.empty": "先にアドレスを入力してください。",
    "addr.loopback":
      "{url} はこのマシンでしか開けません。ほかのデバイスからは届きません。",
    "addr.adopt": "{alias} を __DEN_TITLE__ のアドレスにする",
    "addr.adopted": "保存しました: {url} がアドレスになりました。",
    "set.workspace.approvals_policy":
      "このプロジェクトでのエージェントの書き込み",
    "set.workspace.approvals_policy.d":
      "先に確認する: カードが表示され、許可を待ちます。そのまま実行: ベルの履歴に残り、何もポップアップしません。秘密情報、削除、お金、エージェントの権限を広げる操作は常に確認します。",
    "set.workspace.approvals_policy.o.auto": "そのまま実行",
    "set.workspace.approvals_policy.o.ask": "先に確認する",
    "set.workspace.approvals_policy.here": "このプロジェクト用に設定済み。",
    "set.workspace.approvals_policy.same": "全プロジェクトと同じ。",
    "set.workspace.approvals_policy.follow": "全プロジェクトに合わせる",
    "set.workspace.approvals_watch": "このプロジェクトのウォッチ",
    "set.workspace.approvals_watch.d":
      "これらへのエージェントの書き込みは、種類にかかわらず先に確認します。カンマ区切り: project:<name>、repo:<name>、service:<repo>/<name>、persona:<id>、agent:<id>、または名前だけ。",
    "set.workspace.approvals_critical": "このプロジェクトの重要な書き込み",
    "set.workspace.approvals_critical.d":
      "このプロジェクトで常に確認するエージェントの書き込みの種類。カンマ区切り、例: repo_clone, service_try。",
    "set.agents.approvals_writes": "書き込みの種類ごと",
    "set.agents.approvals_writes.d": "エージェントの書き込みの種類ごとに、先に確認するか、そのまま実行するか。",
    "set.workspace.approvals_writes": "ここでの書き込みの種類ごと",
    "set.workspace.approvals_writes.d": "エージェントの書き込みの種類ごとに、先に確認するか、そのまま実行するか。",
    "set.agents.approvals_policy": "エージェントの書き込み",
    "set.agents.approvals_policy.d":
      "先に確認する: カードが表示され、許可を待ちます。そのまま実行: ベルの履歴に残り、何もポップアップしません。秘密情報、削除、お金、エージェントの権限を広げる操作は常に確認します。",
    "set.agents.approvals_policy.o.auto": "そのまま実行",
    "set.agents.approvals_policy.o.ask": "先に確認する",
    "set.agents.approvals_watch": "ウォッチ",
    "set.agents.approvals_watch.d":
      "これらへのエージェントの書き込みは、種類にかかわらず先に確認します。カンマ区切り: project:<name>、repo:<name>、service:<repo>/<name>、persona:<id>、agent:<id>、または名前だけ。",
    "set.agents.approvals_critical": "重要な書き込み",
    "set.agents.approvals_critical.d":
      "すべてのプロジェクトで常に確認するエージェントの書き込みの種類。カンマ区切り、例: repo_clone, service_try。",
    "set.server.health_poll": "表示中のヘルスチェック",
    "set.server.health_poll.d":
      "開いて表示中のページが各サービスのヘルスを確認する間隔: 2〜300 秒。__DEN_CLI__ config health_poll.visible_seconds=5",
    "set.server.health_poll_hidden": "非表示タブでのヘルスチェック",
    "set.server.health_poll_hidden.d":
      "非表示のタブにあるページがヘルスを確認する間隔: 10〜3600 秒。表示中のページがないとき、チェックは最大でもこの間隔でしか実行されません。表示に戻ると、すぐに確認します。__DEN_CLI__ config health_poll.hidden_seconds=60",
    "set.server.git_reads": "同時に実行する git の読み取り",
    "set.server.git_reads.d":
      "ページがリポジトリを読むとき (テストページのブランチやコミットなど) に Den が同時に実行する git プロセスの数: 1〜64。__DEN_CLI__ config git_reads.at_once=16",
    "set.agents.held_wait": "依頼があなたの許可を待つ時間",
    "set.agents.held_wait.d":
      "エージェントの依頼が期限切れになるまであなたの許可を待つ時間: 10 分から 7 日 (10080)。その間ずっと通知ベルに表示され、再起動後も残ります。古い依頼を許可すると、先にもう一度確認します。__DEN_CLI__ config held_writes.wait_minutes=1440",
    "set.server.install_mode": "このインストールの種類",
    "set.server.install_mode.d":
      "個人用: 一人の自分のマシン。エージェントはサンドボックスの外で動くので、Docker、ソケット、あなたのツールが使えます。お金、削除、セキュリティ、他の人への操作を除き、設定を確認なしで変更します。厳格: 会社のインストールや共有マシン向け。サンドボックスが有効で、エージェントの書き込みは承認ポリシーに従います。あなたが自分で設定した値はそのまま残ります。__DEN_CLI__ config install_mode=strict",
    "set.server.install_mode.o.personal": "個人用",
    "set.server.install_mode.o.strict": "厳格",
    "set.agents.settings_limits":
      "設定を変えるエージェント: 上限とパフォーマンス",
    "set.agents.settings_limits.d":
      "上限、タイムアウト、間隔: 同時に動くエージェントの数、Den の待ち時間。 確認なしの変更は監査に記録され、更新情報でお知らせします。",
    "set.agents.settings_limits.o.auto": "確認なしで変更 (知らせる)",
    "set.agents.settings_limits.o.ask": "確認する",
    "set.agents.settings_limits.o.never": "許可しない",
    "set.agents.settings_look": "設定を変えるエージェント: 見た目とレイアウト",
    "set.agents.settings_look.d":
      "Den の見た目と知らせ方: タブ、レール、アラート、通知を止める時間。 確認なしの変更は監査に記録され、更新情報でお知らせします。",
    "set.agents.settings_look.o.auto": "確認なしで変更 (知らせる)",
    "set.agents.settings_look.o.ask": "確認する",
    "set.agents.settings_look.o.never": "許可しない",
    "set.agents.settings_integrations": "設定を変えるエージェント: 連携",
    "set.agents.settings_integrations.d":
      "エディター、ターミナル、ランタイム、Hub、GitHub。 確認なしの変更は監査に記録され、更新情報でお知らせします。",
    "set.agents.settings_integrations.o.auto": "確認なしで変更 (知らせる)",
    "set.agents.settings_integrations.o.ask": "確認する",
    "set.agents.settings_integrations.o.never": "許可しない",
    "set.agents.settings_network":
      "設定を変えるエージェント: ネットワークとアクセス",
    "set.agents.settings_network.d":
      "Den のアドレス、エッジ、サインインの制限、埋め込み。 確認なしの変更は監査に記録され、更新情報でお知らせします。",
    "set.agents.settings_network.o.auto": "確認なしで変更 (知らせる)",
    "set.agents.settings_network.o.ask": "確認する",
    "set.agents.settings_network.o.never": "許可しない",
    "set.agents.settings_agent_powers":
      "設定を変えるエージェント: エージェントの権限",
    "set.agents.settings_agent_powers.d":
      "サンドボックス、権限付与、承認、シークレット、インストールの種類。常に確認するか、拒否されます。 確認なしの変更は監査に記録され、更新情報でお知らせします。",
    "set.agents.settings_agent_powers.o.ask": "確認する",
    "set.agents.settings_agent_powers.o.never": "許可しない",
    "set.server.login_env": "コマンドでシェルのプロファイルを使う",
    "set.server.login_env.d":
      "オンにすると、__DEN_TITLE__ が実行するコマンドは、バックグラウンドで動いていてもログインシェルの環境を受け取ります。__DEN_CLI__ config services.login_env=true",
    "set.server.login_env_skip": "シェルから取り込まない変数",
    "set.server.login_env_skip.d":
      "コマンドがシェルのプロファイルから受け取らない変数名をカンマで区切って指定します。__DEN_CLI__ config services.login_env_skip=NAME,OTHER",
    "set.server.login_env_read": "シェルのプロファイルを読み直す",
    "set.server.login_env_read.d":
      "__DEN_TITLE__ は起動時に読み込みます。変数を変更したら読み直してください。",
    "loginEnv.read": "読み直す",
    "loginEnv.ok": "読み込みました。",
    "loginEnv.off": "オフです。",
    "loginEnv.failed": "読み込めませんでした。理由は Doctor に表示されます。",
    "set.server.restore_services": "再起動後にサービスを再開する",
    "set.server.restore_services.d":
      "オンにすると、マシンまたは __DEN_TITLE__ の再起動後、動いていたサービスが数件ずつ自動で再開します。あなたが停止したサービスは停止したままです。再開したものはベルでお知らせします。__DEN_CLI__ config services.restore_on_boot=true",
    "set.agents.resume_batch": "一度に再起動するエージェント数",
    "set.agents.resume_batch.d":
      "再起動のあと、または Hub のツールが変わったとき、エージェントはこの数ずつ再起動します。作業中だったものが先です。0 にするとすべて同時に再起動します。__DEN_CLI__ config agents.resume.batch=4",
    "set.agents.resume_gap": "再起動グループの間隔",
    "set.agents.resume_gap.d":
      "エージェントの再起動グループが始まってから、次のグループまで待つ時間。__DEN_CLI__ config agents.resume.gap_seconds=30",
    "set.agents.resume_load": "再起動を止める負荷",
    "set.agents.resume_load.d":
      "マシンの 1 分間の負荷がこれを超えている間、次のエージェント再起動グループは待ちます。0: 制限なし。既定はコア数 × 2 です。__DEN_CLI__ config agents.resume.load_ceiling=16",
    "set.agents.resume_max_wait": "負荷で再起動を待たせる最長時間",
    "set.agents.resume_max_wait.d":
      "エージェントがこれだけ待つと、負荷が高いままでもそのグループを再起動します（これまでどおり数件ずつ）。0: 負荷が高い間はいつまでも待ちます。__DEN_CLI__ config agents.resume.max_wait_seconds=600",
    "set.agents.issue_writes": "GitHub の issue を書けるロール",
    "set.agents.issue_writes.d":
      "自分のプロジェクトの GitHub リポジトリで、issue の作成、コメント、ラベル付け、マイルストーン設定をすぐに行えるエージェントのロールです。すべて記録されます。カンマ区切り、空欄はなし。未設定: planner、orchestrator、lead、sde、builder、reviewer、install（__DEN_TITLE__ 自身のエージェント）。__DEN_CLI__ config agents.issue_writes=[planner,sde]",
    "set.agents.issue_writes_per_hour":
      "1 時間あたりの GitHub issue の書き込み数",
    "set.agents.issue_writes_per_hour.d":
      "すべてのエージェントを合わせて 1 時間に行える issue の書き込み数です。超えると、エージェントに待ち時間が伝えられます。__DEN_CLI__ config agents.issue_writes_per_hour=60",
    "set.agents.issue_writes_visibility_minutes":
      "リポジトリの公開範囲を再確認するまでの時間",
    "set.agents.issue_writes_visibility_minutes.d":
      "公開リポジトリ、または公開範囲がわからないリポジトリにエージェントが投稿するテキストは、先にリストの名前が含まれていないか確認されます。これは、リポジトリの公開範囲を GitHub に再確認するまで保持する分数です。公開に変わったリポジトリも、すぐに確認の対象になります。1 から 1440。__DEN_CLI__ config agents.issue_writes_visibility_minutes=10",
    "set.agents.issue_writes_public":
      "公開リポジトリにエージェントが issue を書く",
    "set.agents.issue_writes_public.d":
      "オンの場合、エージェントは公開リポジトリに issue とコメントを作成できます。テキストは先にリストの名前がないか確認され、フッターにはエージェント名もインストール名も入りません。オフの場合、公開リポジトリへの書き込みは拒否されます。オンにするにはあなたの許可が必要です。__DEN_CLI__ config agents.issue_writes_public=false",
    "ap.do.agent_import":
      "会話 {session} をプロジェクト「{project}」の {persona} エージェントとして取り込む",
    "ap.do.approval_policy": "すべてのプロジェクトの承認ポリシーを {to} に変更",
    "ap.do.approval_policy.project":
      "プロジェクト {where} の承認ポリシーを {to} に変更",
    "ap.do.pr_close": "{repo} のプルリクエスト {pr} を閉じる: {comment}",
    "set.agents.default_mode": "エージェントのモード: Den 全体の既定",
    "set.agents.default_mode.d":
      "__DEN_TITLE__ エージェントを含むすべてのエージェントが動くモードです。プロジェクトが上書きした場合を除きます。優先順位: エージェント独自の設定、次にプロジェクト、次に Den 全体の既定、最後にペルソナ。変更は、動いているエージェントにもターンの終わりに自動で反映されます。",
    "set.agents.default_mode.o.persona": "各ペルソナのモード",
    "set.agents.default_mode.o.ask": "すべて確認する",
    "set.agents.default_mode.o.edits": "編集を自動承認",
    "set.agents.default_mode.o.auto": "自動モード",
    "set.agents.default_mode.o.all": "すべて自動承認",
    "set.editor.open": "ファイルリンクを開くエディター",
    "set.editor_overrides": "言語ごとの IDE",
    "set.terminal": "既定のターミナル",
    "set.shell.pages": "ページ",
    "set.shell.pins": "ピン留め",
    "set.shell.collapsed": "レールを折りたたむ",
    "set.shell.dock": "実行ドックを開く",
    "set.graph.workspaces": "プロジェクト一覧",
    "set.graph.groupBy": "リポジトリのグループ分け",
    "set.graph.direction": "方向",
    "set.graph.group": "枠",
    "set.graph.density": "カード",
    "set.graph.panelWidth": "詳細パネル",
    "set.workspace.hub": "Hub のプロジェクト",
    "hubp.offline": "このインストールはまだ Hub に接続されていません。",
    "hubp.connect": "設定 › Hub で接続",
    "hubp.suggested": "Hub のおすすめ",
    "hubp.others": "あなたの会社のほかの Hub プロジェクト",
    "hubp.whyRepo": "同じリポジトリ",
    "hubp.whyName": "同じ名前",
    "hubp.link": "リンク",
    "hubp.elsewhere":
      "{project} は別の Hub（{host}、{company}）の「{name}」を指しています。この Den は {nowHost}（{nowCompany}）に接続しているため、このリンクは無効です。ここでリンクし直すか、リンクを解除してください。",
    "hubp.relink": "リンクし直す",
    "hubp.unlink": "リンクを解除",
    "hubp.none": "あなたの会社にはまだ Hub のプロジェクトがありません。",
    "hubp.noOther": "切り替えられる Hub のプロジェクトはほかにありません。",
    "hubp.failed": "Den は Hub のプロジェクトを取得できませんでした。",
    "hubp.cantSee": "Den Hub は {repo} を参照できません。",
    "hubp.giveAccess": "{org} へのアクセスを Den Hub に許可",
    "hubp.noHub":
      "このインストールは Hub に接続されていません。リンクできるものはまだありません。",
    "hubp.connectBtn": "Hub に接続",
    "hubp.sideProject": "プロジェクト",
    "hubp.sideHub": "Hub プロジェクト",
    "hubp.byId":
      "Den は Hub プロジェクトを非表示の ID でリンクします。Hub でプロジェクト名や短い名前を変えても、リンクは切れません。",
    "hubp.linkedWhen":
      "このインストールが Hub に接続したときにリンクされました。",
    "hubp.does":
      "{project} のエージェントが作る文書・モック・コメントは、Hub の {hub} に入ります。",
    "hubp.more": "詳細",
    "hubp.moreNote":
      "Den が Hub に接続したときにリンクしました。Den が違う Hub プロジェクトを選んだときだけ変更してください。",
    "hubp.switchL": "別の Hub プロジェクトを使う",
    "hubp.switch": "切り替え",
    "hubp.unlinkDoes":
      "リンクを解除すると、これが止まります。{project} のエージェントが新しく作る文書・モック・コメントは Hub の「未分類」に入ります。すでに {hub} にあるものはそのまま残ります。Den に表示される名前も変わりません。",
    "hubp.cliL": "ターミナルから:",
    "hubp.waiting":
      "Den は {project} に合う Hub プロジェクトを判断できないため、選ぶまで {project} の分は何も保存されません。",
    "hubp.pickBtn": "Hub プロジェクトを選ぶ",
    "hubp.notLinked":
      "未リンクです。{project} のエージェントが作る文書・モック・コメントは Hub の「未分類」に入ります。",
    "hubp.linkProject": "{project} を Hub プロジェクトにリンク",
    "hubp.scope":
      "リンクされるのはプロジェクト「{project}」だけです。ほかのプロジェクトは変わりません。",
    "hubp.createOpt": "Hub プロジェクト「{name}」を作成",
    "hubp.newName": "Hub での名前",
    "hubp.create": "作成",
    "hubp.nameEmpty": "Hub プロジェクトの名前を入力してください。",
    "hubp.nameLong": "Hub プロジェクトの名前は 80 文字までです。",
    "hubp.asked":
      "Den は {project} のために Hub プロジェクト「{name}」の作成を Hub に依頼しました。",
    "hubp.youAllow":
      "あなたは Hub のオーナーです。Hub で許可すると、Den が {project} をリンクします。",
    "hubp.allowBtn": "Hub で許可",
    "hubp.ownerMust":
      "Hub で {company} のオーナーが許可する必要があります。許可されると Den が {project} を自動でリンクします。",
    "hubp.ownerMustAny":
      "Hub であなたの会社のオーナーが許可する必要があります。許可されると Den が {project} を自動でリンクします。",
    "hubp.declined":
      "Hub のオーナーが Hub プロジェクト「{name}」を却下しました。Hub プロジェクトを選ぶか、もう一度依頼してください。",
    "hubp.ended":
      "「{name}」の Hub への依頼は変更なしで終わりました。もう一度依頼してください。",
    "hubp.createW": "Hub に「{name}」の作成を依頼しています…",
    "hubp.createS": "依頼しました。Hub でオーナーが許可します。",
    "hubp.createF":
      "Hub は依頼を受け付けませんでした。何も作成されていません。",
    "hub.legacy":
      "このインストールは古い Hub トークンを使っています。Den が置き換えられない場所に保存されています。新しいトークンに移すには再接続してください。",
    "hub.addressMore": "Hub のアドレス…",
    "hub.justConnected":
      "{company}（{host}）に接続しました。別の会社のつもりでしたか？",
    "hub.switching":
      "{to} に切り替え中です。終えるにはそこでサインインしてください。それまで __DEN_TITLE__ は {from} のままです。",
    "hub.switchEnded":
      "{to} への切り替えはサインインを待ちすぎたため終了しました。__DEN_TITLE__ は {from} のままです。",
    "hub.switchSignin": "新しい Hub にサインイン",
    "hub.reconnect": "再接続",
    "hub.cw.done": "Hub（{company}）に接続しました。",
    "hub.cw.doneNoCo": "Hub に接続しました。",
    "hub.cw.linked": "同じ承認で {n} 個のプロジェクトをリンクしました。",
    "hub.cw.linkedNew":
      "同じ承認で {n} 個のプロジェクトをリンクしました（新規 {made} 個）。",
    "hub.cw.notCreated": "{key}：作成されませんでした。",
    "hub.cw.notCreatedWhy": "{key}：作成されませんでした（{detail}）。",
    "hub.cw.notDone": "{key}：Hub で完了しませんでした。",
    "hub.cw.notDoneWhy": "{key}：Hub で完了しませんでした（{detail}）。",
    "hub.cw.later": "{key}：あなたの確認を待っています。",
    "hub.cw.fb.oldHub":
      "この Hub はまだ接続時にプロジェクトをリンクしません。プロジェクトはここであなたの確認を待ちます。",
    "hub.cw.fb.otherList":
      "Hub の応答は別のプロジェクト一覧に対するものでした。プロジェクトはここであなたの確認を待ちます。",
    "hub.cw.fb.badAnswer":
      "プロジェクトに関する Hub の応答を Den が読めませんでした。プロジェクトはここであなたの確認を待ちます。",
    "hub.cw.fb.rebind":
      "Den は Hub の記録をこの Hub に移せませんでした。プロジェクトはここであなたの確認を待ちます。",
    "hub.cw.fb.tooMany":
      "接続で Hub に送れるのは 50 個のプロジェクトまでです。プロジェクトはここであなたの確認を待ちます。",
    "hub.cw.fb.tooBig":
      "プロジェクト一覧が 6 KB を超えていました。プロジェクトはここであなたの確認を待ちます。",
    "hub.cw.fb.badKey":
      "Hub が照合できない文字を含むプロジェクト名があります。プロジェクトはここであなたの確認を待ちます。",
    "hub.cw.fb.twice":
      "同じプロジェクトが 2 回含まれていました。プロジェクトはここであなたの確認を待ちます。",
    "hub.cw.review":
      "下の {n} 個のプロジェクトを確認してから、「接続してすべてリンク」を押してください。",
    "hub.cw.cannot":
      "Hub はまだプロジェクトを一覧表示できません。できるようになったら 設定 › Hub でリンクしてください。",
    "hubgh.offline": "このインストールはまだ Hub に接続されていません。",
    "hubgh.failed":
      "Den は GitHub へのアクセスについて Hub に問い合わせできませんでした。",
    "hubgh.noOrgs": "まだ Hub にリポジトリを送っていません。",
    "hubgh.line": "{org}: Den Hub が読めるのは {what} です。",
    "hubgh.all": "すべてのリポジトリ",
    "hubgh.some": "{m} 件中 {n} 件のリポジトリ",
    "hubgh.none": "なし (アクセスなし)",
    "hubgh.give": "Den Hub にアクセスを許可",
    "hubgh.change": "リポジトリを変更",
    "hubgh.error":
      "Den Hub は GitHub で {org} を確認できませんでした: {reason}。後でもう一度お試しください。",
    "hubgh.errorNoReason":
      "Den Hub は GitHub で {org} を確認できませんでした。後でもう一度お試しください。",
    "hubgh.retry": "もう一度確認",
    "set.distribution.hub_github": "Den Hub の GitHub アクセス",
    "set.agents.hub_github": "Den Hub の GitHub アクセス",
    "hubla.noProjects":
      "ありません。どのプロジェクトにも Hub プロジェクトがあります。",
    "hubla.linked": "{n} 件のプロジェクトをリンクしました。",
    "hubla.failed":
      "{n} 件をリンクできませんでした: {names}。もう一度お試しください。",
    "hubla.failedAll":
      "{names} をリンクできませんでした。もう一度お試しください。",
    "hubrv.title": "この Den を {company} に接続",
    "hubrv.titleNo": "この Den のプロジェクトを Hub にリンク",
    "hubrv.offline":
      "Hub が応答しませんでした。会社はわかっていますが、プロジェクトを一覧できません。何も変更していません。",
    "hubrv.youAre": "あなたは{role}です",
    "hubrv.signedAs": "{login} としてサインイン中",
    "hubrv.role.owner": "オーナー",
    "hubrv.role.member": "メンバー",
    "hubrv.retry": "再試行",
    "hubrv.allMatch":
      "{n} 件のプロジェクトがすべて一致しています。選ぶものはありません。",
    "hubrv.why.repo": "同じリポジトリ",
    "hubrv.why.name": "同じ名前",
    "hubrv.why.picked": "あなたの選択",
    "hubrv.why.linked": "リンク済み",
    "hubrv.why.new": "合う Hub プロジェクトがありません: 新規作成",
    "hubrv.why.pick": "2 つの Hub プロジェクトが合います: 1 つ選んでください",
    "hubrv.waiting":
      "新しい Hub プロジェクト。Hub でオーナーの適用を待っています",
    "hubrv.was": "{host} の「{name}」にリンクされていました。ここでは{why}",
    "hubrv.wasCo":
      "{host}(会社 {company})の「{name}」にリンクされていました。ここでは{why}",
    "hubrv.offlineRow": "Hub がプロジェクト一覧に応答しませんでした",
    "hubrv.create": "「{name}」を作成",
    "hubrv.suggested": "おすすめ",
    "hubrv.choose": "「{project}」の Hub プロジェクトを選択",
    "hubrv.search": "{n} 件のプロジェクトを検索",
    "hubrv.noMatch": "一致する Hub プロジェクトはありません。",
    "hubrv.noProjects": "この会社の Hub にはまだプロジェクトがありません。",
    "hubrv.use": "{name} を使う",
    "hubrv.createInstead": "代わりに「{name}」を作成",
    "hubrv.cancel": "キャンセル",
    "hubrv.change": "変更",
    "hubrv.openPlan": "Hub のプランページを開く",
    "hubrv.apply": "接続してすべてリンク",
    "hubrv.applyNote":
      "リンクはすぐに適用されます。新しいプロジェクトは Hub のプランページを開きます。そこで 1 回適用すればすべて作成されます。",
    "hubrv.member":
      "{n} 件の新しいプロジェクトはオーナーの承認に回ります。あなたはメンバーなので、Hub がオーナーに適用を依頼します。リンクはすぐに適用されます。",
    "hubrv.doneTitle": "{company} に接続しました",
    "hubrv.doneTitleNo": "完了",
    "hubrv.linkedLine": "{project} → {name}({why})",
    "hubrv.creatingLine":
      "{project}: 新しい Hub プロジェクト {name} は Hub での適用を待っています。適用されるとリンクされます。",
    "hubrv.skip.duplicate": "{project}: 2回指定されたため、1回だけ行いました。",
    "hubrv.skip.unknown":
      "{project}: 未実行: ここにそのプロジェクトはありません。",
    "hubrv.skip.offline":
      "{project}: 未実行: Hub が応答しませんでした。もう一度お試しください。",
    "hubrv.skip.stale":
      "{project}: 未実行: もうこの会社の Hub プロジェクトではありません。",
    "hubrv.skip.waiting":
      "{project}: 未実行: 新しい Hub プロジェクトがすでにオーナーを待っています。",
    "hubrv.skip.hub": "{project}: 未実行: Hub の応答: {why}",
    "hubrv.skip.name": "{project}: 未実行: 名前は 1〜80 文字にしてください。",
    "hubrv.asked": "新しいプロジェクトを Hub に依頼しました。",
    "hubrv.switch": "会社を切り替え",
    "set.agents.hub_link_all": "判断できない候補",
    "set.agents.hub_link_all.d":
      "リンクすると、プロジェクトが Hub プロジェクトとつながり、エージェントがそこにドキュメント、モック、コメントを保存します。どの Hub プロジェクトが合うか Den が判断できないときだけ、ここに表示されます。1つ選んで「リンク」を押してください。それまで、そのプロジェクトの分は何も保存されません。",
    "set.agents.hub_delivery_loop": "Hub のデリバリーループ",
    "set.agents.hub_delivery_loop.d":
      "オンにすると、Hub に接続したプロジェクトで Den が起動するすべてのエージェントの指示にデリバリーループが入ります。要件ドキュメントは Hub に、issue は完全な形でリンク、レビューとフィードバックは Hub のスレッドで、ステータスは git から。オフにすると、プロジェクトがオンにしない限り、ここのすべてのプロジェクトで外れます。エージェントの次の起動から反映されます。",
    "set.agents.hub_skills": "Hub のスキル",
    "set.agents.hub_skills.d":
      "オン（Hub を接続したときの既定）にすると、Den は Hub で承認されたスキルのコピーを保持し、Claude Code エージェントに次の起動時に渡します。コードを含むバージョンは、オーナーまたは管理者が Hub でそのコードを承認するとエージェントに渡されます。オフの場合、Den は何も取得せず、何も渡しません。",
    "set.agents.hub_new_text_versions": "新しいバージョン",
    "set.agents.hub_new_text_versions.d":
      "共有のペルソナやスキルに、承認された新しいバージョンが出たときの Den の動作です。承認されたら使う: エージェントは次の起動で取り込みます。先に確認する: テキストでもコードでも、新しいバージョンを許可するまでエージェントは今のバージョンを使い続けます。__DEN_CLI__ config hub.new_text_versions=auto",
    "set.agents.hub_new_text_versions.o.auto": "承認されたら使う",
    "set.agents.hub_new_text_versions.o.ask": "先に確認する",
    "set.agents.hub_delivery_max_queue_days": "Hub の項目を保持する日数",
    "set.agents.hub_delivery_max_queue_days.d":
      "まだ受け取れないエージェント(停止中、作業中、またはあなたの返事待ち)を待っている Hub のコメントやメッセージを、Den が何日保持するか: 1〜365 日。それを過ぎると Den は破棄し、届かなかったことを知らせます。Den を再起動すると、この日数の数え直しが始まります。__DEN_CLI__ config hub.delivery_max_queue_days=7",
    "set.agents.hub_groups": "Hub のグループ",
    "set.agents.hub_groups.d":
      "エージェントページに Hub のグループを表示するか（一覧の切り替えの「プロジェクト」の横の「グループ」）。自動: Den Hub がグループに対応しているとき。オフ: Den は Hub にグループを一切たずねません。__DEN_CLI__ config hub.groups=auto",
    "set.agents.hub_groups.o.auto": "自動",
    "set.agents.hub_groups.o.on": "オン",
    "set.agents.hub_groups.o.off": "オフ",
    "set.agents.hub_groups_cache": "グループの保持時間",
    "set.agents.hub_groups_cache.d":
      "Den が Hub のグループのコピーをメモリに保持し、次に Hub にたずねるまでの時間: 5〜3600 秒。エージェントページの「再試行」ですぐに Hub にたずねます。__DEN_CLI__ config hub.groups_cache_seconds=30",
    "set.workspace.hub_delivery_loop":
      "Hub のデリバリーループ: このプロジェクト",
    "set.workspace.hub_delivery_loop.d":
      "このプロジェクトのエージェントの指示に Hub のデリバリーループを入れるかどうか。インストール全体の設定より優先されます。エージェントの次の起動から反映されます。",
    "set.workspace.hub_delivery_loop.o.install": "全体と同じ",
    "set.workspace.hub_delivery_loop.o.on": "オン",
    "set.workspace.hub_delivery_loop.o.off": "オフ",
    "set.workspace.agents_max_per_project":
      "プロジェクトごとのエージェント数: このプロジェクト",
    "set.workspace.agents_max_per_project.d":
      "このプロジェクトのエージェントを同時に動かせる数です。空か 0 なら「プロジェクトごとのエージェント数」を使います。それより低い値だけ設定できます。これを超える起動は拒否され、どの上限で止まったかが表示されます。",
    "set.workspace.hub_delivery_loop_extra": "Hub のデリバリーループへの追加",
    "set.workspace.hub_delivery_loop_extra.d":
      "このプロジェクト独自のテキスト。エージェントの指示で、Den のループの後に追加されます。Den の文面は編集できません。空なら何も追加しません。",
    "ub.intro":
      "どの Hub プロジェクトが合うか、Den には判断できません。それぞれ1つ選んで「リンク」を押してください。",
    "ub.why.repos": "2つの Hub プロジェクトが同じリポジトリを持っています",
    "ub.why.split":
      "リポジトリは1つの Hub プロジェクトに、名前は別の Hub プロジェクトに一致します",
    "ub.why.names": "2つの Hub プロジェクトが同じ名前です",
    "ub.pick": "{project} の Hub プロジェクトを選ぶ",
    "ub.link": "リンク",
    "ub.waiting": "このプロジェクトの分は、まだ何も保存されていません。",
    "ub.empty":
      "どの一致もはっきりしています。どの Hub プロジェクトが合うか判断できないときだけ、ここに表示されます。",
    "ub.repos": "同じリポジトリ",
    "ub.name": "同じ名前",
    "ub.clear": "{project}: Hub の候補",
    "set.workspace.editor": "このプロジェクトの IDE",
    "set.agents.runtimes": "ランタイム",
    "set.agents.layout": "エージェントタブのレイアウト",
    "set.cli.local_dev": "ローカル環境",
    "set.cli.cli_tabs": "ターミナルのタブ",
    "set.agents.keep_running": "ログアウト後もエージェントを動かす",
    "set.cli.log_window_lines": "ログ欄の行数",
    "set.server.restart": "Den を再起動",
    "set.cli.web_port": "あなたの web ポート",
    "set.cli.signin": "ブラウザのサインイン",
    "set.cli.sudo": "管理者パスワード",
    "set.cli.op_token": "1Password トークン",
    "set.cli.github_token": "エージェント用の GitHub トークン",
    "set.access.owner": "オーナー",
    "set.access.devices": "リンク済みデバイス",
    "set.access.waiting": "承認待ちのデバイス",
    "set.embed.url_max": "リンクのコンテキストの最大長",
    "set.embed.app_keys": "アプリキー",
    "set.embed.app_key_audit":
      "1 行のアクティビティにまとめるアプリキーの読み取り",
    "set.embed.origins": "エージェントを埋め込めるウェブアプリ",
    "set.embed.key_minutes": "埋め込みパネルの許可の有効時間",
    "set.embed.context_max_kb": "共有するページの最大サイズ",
    "set.access.machine_name": "マシン名",
    "set.agents.git_name": "エージェントのコミット名",
    "set.agents.git_email": "エージェントのコミットのメール",
    "ident.toast": "このデバイスは {host} の {name} にサインインしました",
    "acct.roleOwner": "オーナー",
    "acd.gAccount": "あなた",
    "acd.gLook": "表示",
    "acd.agentsTab": "エージェントタブ",
    "acd.projectsGraph": "プロジェクトとグラフ",
    "acd.shown": "表示",
    "acd.title": "あなたの設定",
    "acd.profile": "プロフィール",
    "acd.profileD": "この Den にサインインしている人。",
    "acd.name": "名前",
    "acd.login": "GitHub",
    "acd.role": "役割",
    "acd.local": "このコンピューター",
    "acd.browser": "このブラウザー",
    "acd.search": "検索",
    "acd.back": "{title} に戻る",
    "acd.none": "「{q}」に一致する項目はありません",
    "acd.close": "閉じる",
    "acd.loadFailed":
      "設定を読み込めませんでした。ページを再読み込みしてください。",
    "acd.moved": "あなた自身の設定は、サイドバーのあなたの名前から開けます。",
    "acd.open": "開く",
    "set.access.approveNeedsBrowser":
      "デバイスの承認には、サインイン済みのブラウザーが必要です。このページで改めてサインインしてから承認してください。",
    "set.access.approveNotAgent":
      "デバイスを承認できるのは人だけで、その人自身のサインイン済みブラウザーから行います。",
    "set.access.wrongCode":
      "そのコードは、そのコンピューターの画面のコードと一致しません。確認して、もう一度入力してください。",
    "set.access.tooManyTries":
      "試行回数が多すぎます。1 分待ってから、もう一度お試しください。",
    "set.access.ended":
      "そのリクエストは終了したか、期限切れです。何も許可していません。",
    "set.access.pair": "デバイスをペアリング",
    "set.access.pair_requests":
      "アドレスごとの新しいサインイン要求 (1 分あたり)",
    "set.access.pair_requests.d":
      "1 つのアドレスが 1 分間にサインインを要求できる新しいデバイスの数です。超えた分は 1 分たつまで受け付けません。__DEN_CLI__ config web.pair_requests_per_minute=30",
    "set.access.approve_attempts": "承認時に許される誤ったコードの数",
    "set.access.approve_attempts.d":
      "下の時間内にデバイスの承認で受け付ける誤ったコードの数です。超えると待ちになります。__DEN_CLI__ config web.approve_attempts=10",
    "set.access.approve_window": "誤ったコードを数える時間 (秒)",
    "set.access.approve_window.d":
      "誤ったコードを数える時間です。過ぎると、もう一度承認を試せます。__DEN_CLI__ config web.approve_window_seconds=30",
    "set.access.local_reads_need_proof":
      "このマシンからの閲覧にサインインを必須にする",
    "set.access.local_reads_need_proof.d":
      "オフでは、コンテナを含むこのマシン上のどのプログラムも、サインインなしで Den のページを読めます。オンでは、閲覧にあなたのサインインかエージェント自身のトークンが必要です。Den は https アドレスで開いてください。",
    "set.access.agent_view": "エージェントによるページの閲覧 (読み取り専用)",
    "set.access.agent_view.d":
      "オンにすると、ここで動くエージェントが自分自身としてこのページを読み取り専用で開き、確認やスクリーンショットができます。何も変更せず、開いたページはそのエージェントの名前で記録されます。オフにすると、閲覧がオフであることがエージェントに伝えられます。",
    "set.access.agent_view_minutes": "エージェントの閲覧時間 (分)",
    "set.access.agent_view_minutes.d":
      "エージェントの読み取り専用の閲覧が続く時間。過ぎると終わります。 __DEN_CLI__ config web.agent_view_minutes=10",
    "set.access.sessions_lock_wait":
      "サインインがサインインファイルを待つ時間 (ミリ秒)",
    "set.access.sessions_lock_wait.d":
      "別のコマンドがサインインファイルを変更している間、サインインが待つ時間。過ぎると、もう一度試すよう求めます。 __DEN_CLI__ config web.sessions_lock_wait_ms=2000",
    "set.access.test_installs_here":
      "このコンピューター上のテスト用インストール",
    "set.access.test_install": "テスト用インストール",
    "set.distribution.brand": "製品名",
    "set.distribution.github_org": "GitHub の組織",
    "set.distribution.orgs": "組織のラベル",
    "set.distribution.web_port": "Web ポート",
    "set.distribution.environments": "環境",
    "set.distribution.domain": "エッジのドメイン",
    "err.retry": "再試行",
    "err.copy": "詳細をコピー",
    "err.copied": "コピーしました",
    "ag.title": "エージェント",
    "ag.caption": "{ws} のエージェント",
    "ag.count": "エージェント {n} 件",
    "ag.col.agent": "エージェント",
    "ag.col.runtime": "ランタイム",
    "ag.col.state": "状態",
    "ag.col.cwd": "ディレクトリ",
    "ag.col.started": "開始",
    "ag.col.actions": "操作",
    "ag.listFailed":
      "このプロジェクトのエージェントを一覧できませんでした: {err}",
    "ag.loading": "エージェントを読み込み中…",
    "ag.none": "このプロジェクトにはまだエージェントがありません",
    "ag.personaOf": "ペルソナ {persona}",
    "ag.state.running": "実行中",
    "ag.state.stopping": "停止中…",
    "ag.state.stopped": "停止済み",
    "ag.state.ended": "終了",
    "ag.state.exited": "終了済み",
    "ag.state.exitedCode": "終了済み ({code})",
    "ag.stop": "停止",
    "ag.back": "戻る",
    "ag.stopAsk.title": "{id} を停止しますか？",
    "ag.stopAsk.message": "再開するまで停止したままです。",
    "ag.read.label": "会話",
    "ag.read.terminal": "ターミナル",
    "ag.read.steps": "{n} 件の手順",
    "ag.read.unknown": "送信者不明:",
    "ag.read.empty": "まだ何もありません。下に最初のメッセージを書いてください。",
    "ag.read.cant": "Den は {runtime} の会話を読めないため、ターミナルを表示しています。",
    "ag.read.from.you": "あなた:",
    "ag.read.from.agent": "{name} より:",
    "ag.read.from.hub": "Hub:",
    "ag.read.from.den": "Den:",
    "ag.read.from.summary": "これまでのメッセージの要約",
    "ag.read.state.waiting": "待機中",
    "ag.read.state.delivered": "配信済み",
    "ag.read.state.unconfirmed": "送信済み（未確認）",
    "ag.read.state.failed": "失敗",
    "ag.read.state.failedWhy": "失敗: {why}",
    "ag.read.again": "もう一度送る",
    "ag.read.why.unconfirmed": "確認できませんでした",
    "ag.read.why.removed": "エージェントは削除されました",
    "ag.read.why.notResumable": "エージェントは再開できません",
    "ag.read.why.replaced": "エージェントは置き換えられました",
    "ag.read.why.noRoute": "Den が渡せませんでした",
    "ag.read.why.expired": "待ち時間が長すぎました",
    "ag.read.why.declined": "エージェントが受け付けませんでした",
    "ag.read.why.takenBack": "取り消されました",
    "ag.keys.show": "ターミナルのキー",
    "ag.keys.hide": "ターミナルのキーを隠す",
    "ag.keys.esc": "エスケープ",
    "ag.keys.escKey": "Esc",
    "ag.keys.ctrlc": "コントロール C",
    "ag.keys.ctrlcKey": "Ctrl-C",
    "ag.keys.tab": "タブ",
    "ag.keys.tabKey": "Tab",
    "ag.keys.enter": "エンター",
    "ag.keys.enterKey": "Enter",
    "ag.keys.up": "上矢印",
    "ag.keys.down": "下矢印",
    "ag.keys.left": "左矢印",
    "ag.keys.right": "右矢印",
    "ag.closeShell": "シェルを閉じる",
    "ag.closeShellTip": "このシェルと、その中で動いているものを終了します",
    "ag.newShell": "新しいターミナル",
    "ag.newShellTip": "このプロジェクトのフォルダーで別のシェルを開始します",
    "ag.shellClosed": "{id} を閉じました",
    "ag.resume": "再開",
    "ag.stopName": "{id} を停止",
    "ag.resumeName": "{id} を再開",
    "ag.start": "+ エージェントを開始",
    "ag.persona": "ペルソナ",
    "ag.runtime": "ランタイム",
    "ag.runtime.auto": "ペルソナの既定",
    "ag.runtime.default": "{name}（ペルソナの既定）",
    "ag.unavailable": "利用不可",
    "ag.go": "開始",
    "ag.cancel": "キャンセル",
    "ag.started": "エージェント {id} を開始しました",
    "ag.stopped": "エージェント {id} を停止しました",
    "ag.stillStopping": "{id} はまだ停止中です",
    "ag.resumedFresh": "{id}: まだ再開するものがないため、新しく開始しました",
    "ag.resumedHandoff":
      "{id}: 会話が書き込まれていなかったため、最後の引き継ぎから新しく開始しました",
    "ag.inactive": "プロジェクト {ws} はアクティブではありません",
    "ag.otherTabs": "他のプロジェクトのタブ {n} 件を非表示",
    "ag.showAllActive": "すべてのアクティブで表示",
    "ag.switchedTo": "{ws} に切り替えました",
    "ag.backTo": "{ws} に戻る",
    "ag.pickIn": "{ws} のエージェントを選んでください",
    "ag.switchWs": "{ws} に切り替え",
    "ag.unknownWs": "（その名前のプロジェクトはありません）",
    "ag.resumed": "エージェント {id} を再開しました",
    "ag.state.interrupted": "中断",
    "ag.why.stopped": "{time} に停止しました",
    "ag.why.interrupted": "中断: {name} が再起動しました",
    "ag.why.restartFailed": "再起動後に戻りませんでした: {why}",
    "ag.why.trustDeclined":
      "開始しませんでした: このフォルダは信頼されていません。再開して Yes を選んでください。",
    "ag.why.exited": "終了しました",
    "ag.why.exitedCode": "終了しました（コード {code}）",
    "ag.fresh": "新しく始める",
    "ag.freshName": "{id} を新しく始める",
    "ag.startedFresh": "{id} を新しく始めました",
    "ag.rot.ready": "再起動の準備ができました（{why}）",
    "ag.rot.due": "引き継ぎが必要です（{why}）",
    "ag.rot.compactions": "圧縮 {n} 回",
    "ag.rot.merged": "PR がマージされました",
    "ag.rot.noHandoff":
      "交代しました（{why}）が、handoff.md がありません。再開して書かせるか、新しく始めてください。",
    "ag.rot.badHandoff":
      "交代しました（{why}）が、handoff.md が不完全です。再開して直すか、新しく始めてください。",
    "ag.relaunch": "今すぐ再起動",
    "ag.relaunchName": "{id} を今すぐ再起動",
    "ag.relaunched": "{id} を引き継ぎから再起動しました",
    "ag.freshHandoff": "引き継ぎから新しく始める",
    "ag.relaunchHandoff": "最後の引き継ぎから再起動",
    "ag.rc.autoAsk":
      "交代の時期です（{why}）。待機中になったら Den が引き継ぎを書かせ、再起動します。",
    "ag.rc.waiting":
      "交代の時期です（{why}）。始めたバックグラウンド作業 {n} 件が終わるのを待ってから、Den が交代させます。",
    "ag.rc.autoReady":
      "交代の時期です（{why}）。引き継ぎは準備済み: 待機中になったら Den が再起動します。",
    "ag.rc.ready": "交代の時期です（{why}）。引き継ぎは準備済みです。",
    "ag.rc.missing": "交代の時期です（{why}）。引き継ぎがまだありません。",
    "ag.rc.bad": "交代の時期です（{why}）。引き継ぎが不完全です。",
    "ag.rc.fellBack":
      "交代の時期です（{why}）。2 回頼んでも引き継ぎを書きませんでした。",
    "ag.rc.wanted":
      "交代の時期です（{why}）。引き継ぎが書かれたら Den が再起動します。",
    "ag.rc.write": "引き継ぎを書かせる",
    "ag.rc.writeName": "{id} に引き継ぎを書かせる",
    "ag.rc.keep": "この会話を続ける",
    "ag.rc.keepName": "{id} の会話を続ける",
    "ag.rc.never": "このエージェントには今後たずねない",
    "ag.rc.settings": "設定",
    "ag.rc.from": "圧縮 {n} 回で交代（{src}）。時期が来たら: {mode}（{src2}）",
    "ag.rc.fellBackBad":
      "交代の時期です（{why}）。2 回頼んでも引き継ぎが確認を通りません。",
    "ag.rc.fromNever":
      "圧縮回数によるローテーションはオフ（{src}）、期限時: {mode}（{src2}）",
    "ag.rc.midTurn":
      "キューに入れました: {id} は今のターンが終わると引き継ぎます",
    "ag.rot.context": "コンテキストサイズ",
    "ag.rot.daily": "毎日の時刻",
    "ag.rc.atContext":
      "コンテキストが {n} トークンを超えるとローテーションします",
    "ag.rc.atHour": "毎日 {h}:00 以降にローテーションします",
    "ag.hq.line":
      "引き継ぎは予約済みです。{name} のターンが終わると、Den が引き継ぎを保存して再起動します。操作は不要です。",
    "ag.hq.lineWrite":
      "引き継ぎは予約済みです。{name} のターンが終わると、Den が引き継ぎを保存します。操作は不要です。",
    "ag.hq.now": "今すぐ再起動する",
    "ag.hq.step.waiting": "待機中",
    "ag.hq.step.writing": "引き継ぎを作成中",
    "ag.hq.step.relaunching": "再起動中",
    "ag.hq.step.back": "復帰",
    "ag.hq.cancel": "取り消す",
    "ag.hq.cancelName": "{id} の引き継ぎ待ちを取り消す",
    "ag.rc.neverN": "しない",
    "ag.rc.mode.auto": "自動で再起動",
    "ag.rc.mode.ask": "たずねる",
    "ag.rc.mode.off": "何もしない",
    "ag.rc.menu": "交代の設定",
    "ag.rr.item": "再起動後に再開",
    "ag.rr.default": "ペルソナの設定",
    "ag.rr.on": "{id} は再起動後に自動で再開します",
    "ag.rr.off": "{id} は再起動後も停止したままです",
    "ag.rc.noState": "まだ交代の記録がありません: 次の起動から数えます。",
    "ag.rc.asked": "{id} に引き継ぎを頼みました",
    "ag.rc.askedRelaunch":
      "{id} に引き継ぎを頼みました。確認が通ったら Den が再起動します。",
    "ag.rc.askedResumed":
      "引き継ぎを書かせるため {id} を再開しました。確認が通ったら Den が再起動します。",
    "ag.rc.kept": "{id} の会話を続けます: 回数はやり直しです",
    "ag.rc.keptNever": "{id} の会話を続けます: 今後は交代しません",
    "ag.rc.autoRelaunched":
      "{why}のあと {id} を引き継ぎから再起動しました。前の会話 {old} は残っています。",
    "ag.remove": "削除",
    "ag.removed": "{id} を削除しました",
    "ag.removeShell": "{id} を削除",
    "ag.removedMany": "停止中のエージェント {n} 件を削除しました",
    "ag.undo": "元に戻す",
    "ag.restored": "一覧に戻しました: {ids}",
    "ag.rmAll": "停止中をすべて削除 ({n})",
    "ag.noResume": "{runtime} は会話を再開できません",
    "ag.interrupted": "{name} の再起動でエージェント {n} 件が中断されました",
    "ag.resumeAll": "すべて再開",
    "ag.review": "確認",
    "ag.resumedAll": "エージェント {n} 件を再開しました",
    "pe.configFirst":
      "先に設定を直してください。ペルソナは設定から読み込まれます。",
    "ag.new.title": "エージェントを開始",
    "rt.missingLine": "このマシンで見つからないもの:",
    "rt.install": "インストール…",
    "ag.new.what": "ペルソナとは？",
    "ag.new.details": "詳細: {n}",
    "ag.new.hide": "詳細を隠す",
    "ag.new.newP": "+ 新しいペルソナ",
    "ag.new.plain": "通常のシェル",
    "ag.new.plainP":
      "プロジェクトのフォルダーで開くターミナル。エージェントなし。",
    "ag.new.task": "最初の指示（任意）",
    "ag.new.name": "名前（任意）",
    "ag.new.as": "{id} として開始します",
    "ag.new.openRunning": "実行中のものを開く",
    "ag.new.isRunning": "{id} はすでに実行中です",
    "ag.new.openIt": "開く",
    "ag.new.isStopped": "{id} は停止しています",
    "ag.new.resumeIt": "再開する",
    "ag.new.orNext": "または開始で {id} を作成します",
    "ag.new.taskPh":
      "例: 空の状態のストーリーを担当。デザインに合わせ、テストを追加する。",
    "ag.new.skills": "スキル",
    "ag.new.skillsOn":
      "{n} 件が有効です。作業に合うとき、エージェントが 1 つ読み込みます。",
    "ag.new.skillsNone": "Hub はこのエージェントにスキルを提供していません。",
    "ag.new.skillsNote": "スキルは、Hub がこのエージェントに提供するものです。",
    "ag.new.skillsRuntime": "{runtime} ではまだ使われません。",
    "ag.new.skillsTokens": "起動時に約 {n} トークン増えます",
    "ag.new.skillFrom.company": "会社から",
    "ag.new.skillFrom.person": "あなたの",
    "ag.new.skillFrom.project": "{name} から",
    "ag.new.skillFrom.persona": "{name} から",
    "ag.new.skillHeldCode":
      "会社のオーナーまたは管理者が承認していないコードを含みます。",
    "ag.new.skillHeldUncovered": "保留: {file} は Hub の承認の対象外です。",
    "ag.new.skillHeldLink": "Hub で開く",
    "ag.new.skillHeldOwn": "同じ名前のご自身のプラグインが使われます。",
    "ag.new.skillHeldBad": "Den のコピーを読み取れません。",
    "ag.new.adv": "詳細設定: モデルと権限",
    "ag.new.advNote":
      "既定値はペルソナのものです。ここでの変更はこのエージェントだけに適用され、一覧でエージェントに印が付きます。",
    "ag.new.model": "モデル",
    "ag.new.modelDef": "ペルソナの既定（{m}）",
    "ag.new.ver": "バージョン",
    "ag.new.verDef": "ペルソナの既定（{v}）",
    "ag.bring": "取り込む",
    "ag.bring.title": "会話を取り込む",
    "ag.bring.conv": "会話",
    "ag.bring.help":
      "このプロジェクトのフォルダーまたはそのリポジトリのフォルダーで、Den の外で始めた会話です。新しい順に並びます。",
    "ag.bring.none":
      "このプロジェクトのフォルダーやそのリポジトリのフォルダーに、Den の外で始めた会話はありません。",
    "ag.bring.untitled": "無題の会話",
    "ag.bring.outside": "どのプロジェクトにも属さないフォルダーで始めた会話",
    "ag.bring.outsideHelp":
      "どのプロジェクトにも属さないフォルダー (ホームフォルダーなど) で実行された会話です。取り込むと、下に表示されたそのフォルダーで、このプロジェクトのエージェントとして実行されます。",
    "ag.outside": "{folder} で開始 (プロジェクトの外)",
    "ag.bring.open": "別の場所で開いています",
    "ag.bring.openTip":
      "まだ別のターミナルで開いています。先にそちらで閉じてください",
    "ag.bring.agent": "エージェント {id}",
    "ag.bring.note":
      "実行していたフォルダーで続けます。ここからは Den のツールとガードが適用されます。ペインを閉じても実行は続きます。先にほかのターミナルで閉じてください。Den が開いていると判断できるのは、直近 1 分以内に書き込まれた会話だけです。",
    "ag.keep.model": "会話の {m} をそのまま使います。",
    "ag.keep.modelNew": "これからは {m} で動きます。",
    "ag.keep.from":
      "これからは {p} として働きます: その役割、権限({mode})、Den のツールとガード。履歴はそのまま残ります。",
    "ag.keep.lost":
      "使えなくなるもの: {s}。Den はエージェントを Den のツールだけで動かします。",
    "ag.keep.opt": "{m} のまま",
    "ag.keep.optNone": "今のモデルのまま",
    "ag.keep.advNote":
      "ここで別のモデルを選ばない限り、今のモデルのままです。権限はペルソナから来ます。",
    "ag.pc.item": "ペルソナを変更…",
    "ag.pc.title": "{id} のペルソナを変更",
    "ag.pc.note":
      "Den はいったん停止し、同じ会話を新しいペルソナで再開します。ID、名前、フォルダー、タブはそのままです。",
    "ag.pc.go": "ペルソナを変更",
    "ag.pc.current": "現在",
    "ag.pc.busy":
      "作業中です。このターンの後に変更しますか、それとも今すぐ停止しますか?",
    "ag.pc.after": "このターンの後",
    "ag.pc.now": "今すぐ停止",
    "ag.pc.fresh":
      "{id} は {p} になりました。まだ再開するものがないため、新しく開始しました(会話 ID、フォルダー、範囲は同じ)",
    "ag.freshLine":
      "まだ再開するものがないため、新しく開始しました(会話 ID、フォルダー、範囲は同じ)",
    "ag.pc.done": "{id} は {p} になりました",
    "ag.pc.pending": "このターンが終わると {id} は {p} になります",
    "ag.more": "{id} のその他の操作",
    "ag.chip.stopped": "停止",
    "ag.chip.exited": "終了",
    "ag.chip.interrupted": "中断",
    "agc.label": "{name} へのメッセージ",
    "agc.hint": "送信を押すまで何も送られません。",
    "agc.send": "送信",
    "agc.close": "閉じる",
    "agc.empty": "先にメッセージを書いてください。",
    "agc.sending": "送信中…",
    "agc.sent": "{name} に送信しました。",
    "agc.failed": "送信できませんでした: {e}",
    "agc.stopped":
      "{name} は停止しています。再開してから、もう一度リンクを開いてください。",
    "emb.open": "__DEN_TITLE__ で開く",
    "emb.waiting": "このパネルを表示するページを待っています。",
    "emb.signin": "__DEN_TITLE__ にサインイン",
    "emb.signinWhy":
      "ここでこのエージェントを使うには __DEN_TITLE__ にサインインしてください。",
    "emb.connecting": "接続中…",
    "emb.failed": "問題が発生しました: {e}",
    "emb.notFramed":
      "このパネルはほかのウェブアプリのページの中で使います。エージェントは __DEN_TITLE__ で開いてください。",
    "emc.title": "ウェブアプリを許可",
    "emc.how":
      "エージェントのメッセージ欄にページを入れられます。そこで送信を押すまで何も送られません。許可は短い時間だけ有効です。",
    "emc.what":
      "{origin} がプロジェクト {project} のエージェント {agent} を使うことを許可しますか？",
    "emc.allow": "許可",
    "emc.cancel": "キャンセル",
    "emc.noOpener":
      "ほかのウェブアプリの中にあるエージェントのパネルから開いてください。",
    "emc.done": "許可しました。このウィンドウは閉じます。",
    "agc.shared": "このメッセージと共有するページ",
    "agc.removeShared": "{title} を削除",
    "emb.tooLarge":
      "このページは {size} KB で、上限の {max} KB を超えているため追加されませんでした。上限は 設定 › 埋め込み で設定します。",
    "emb.badShared":
      "共有するページはテキストである必要があります: アドレス、タイトル、テキストまたは HTML。",
    "emb.badUrl": "共有するページには http または https のアドレスが必要です。",
    "ag.link.none":
      "エージェント {id} はここにありません。削除された可能性があります。",
    "ag.apiOnly": "API のみ: {names}",
    "ag.apiOnlyTip":
      "このエージェントは {names} に API を通してのみアクセスします。Den は docker exec、ボリューム、データへのアクセスをブロックし、試行ごとに記録します。セキュリティ境界ではなくガードレールです。",
    "ag.apiOnlyOff": "API のみは未適用",
    "ag.apiOnlyOffTip":
      "このランタイムには Den が使えるフックがないため、{names} の API に制限されません。制限が必要なエージェントには den-claude を使ってください。",
    "ag.mcp.adds": "再起動で Hub のツールが使えます",
    "ag.mcp.reloading": "Hub のツールを読み込むため再起動中",
    "ag.mcp.reloadingTip":
      "Hub のツールが変わりました。Den は次の待機時にこのエージェントを再起動し、使えるようにします。会話はそのまま続きます。",
    "ag.mcp.addsTip":
      "このエージェントの起動後に Hub が接続されたため、まだ Hub のツールがありません。再起動しても会話は続き、ターンの終わりを待ちます。",
    "ag.mcp.drops": "再起動で Hub のツールが外れます",
    "ag.mcp.dropsTip":
      "このエージェントの起動後に Hub が切断されたため、Hub のツールはもう動きません。再起動しても会話は続き、ターンの終わりを待ちます。",
    "ag.mcp.failed": "Hub のツールを読み込めませんでした",
    "ag.mcp.failedTip":
      "このエージェントは起動時に Hub のツールを読み込めませんでした（{error}）。そのため Hub からは連絡できません。再起動しても会話は続き、ターンの終わりを待ちます。",
    "ag.mcp.account": "別の Claude アカウントで開始",
    "ag.mcp.accountTip":
      "このエージェントは、現在の Claude ログインとは別のログインで開始されました。",
    "ag.mcp.den": "再起動で Den {to} のツールが入ります",
    "ag.mcp.denTip":
      "このエージェントの開始後に Den が {to} に更新されたため、Den のツールはまだ {from} のコードで動いています。再起動すると、次のアイドル時に同じ会話のまま {to} のツールを読み込みます。",
    "ag.mcp.restart": "再起動",
    "ag.mcp.restartName": "{id} を次の待機時に再起動",
    "ag.by.label": "一覧の表示",
    "ag.by.need": "対応順",
    "ag.by.project": "プロジェクト",
    "ag.by.group": "グループ",
    "ag.chip.ended": "Den が終了",
    "ag.lose.title": "削除すると保存された作業が失われます。削除しますか？",
    "ag.keep.item": "実行し続ける",
    "ag.keep.off": "プルリクエストの完了で終了させる",
    "ag.keep.tag": "継続理由：{why}",
    "ag.keep.why.marked": "人が指定",
    "ag.keep.why.handoff": "引き継ぎが未完了",
    "ag.keep.why.message": "未配信のメッセージ",
    "ag.keep.why.question": "あなたへの質問",
    "ag.keep.why.watch": "未完了の監視",
    "ag.keep.why.work": "未マージの変更",
    "ag.keep.why.issue": "Issue が未完了",
    "ag.keep.why.unreadable": "保存された作業を確認できません",
    "ag.grp.noHub": "グループは Den Hub の機能です。",
    "ag.grp.connect": "Den Hub に接続",
    "ag.grp.notInPlan":
      "この会社の Den Hub プランにはグループが含まれていません。",
    "ag.grp.openHub": "Hub を開く",
    "ag.grp.guest":
      "この Hub の会社ではゲストのため、グループはここに表示されません。",
    "ag.grp.unreachable":
      "Den Hub に接続できないため、グループを表示できません。",
    "ag.grp.retry": "再試行",
    "ag.grp.noGroups": "グループはまだありません",
    "ag.grp.openGroups": "Hub でグループを開く",
    "ag.grp.lead": "リード: {name}",
    "ag.grp.open": "Hub で {group} を開く",
    "ag.grp.message": "グループにメッセージ",
    "ag.grp.messageName": "Hub で {group} にメッセージ",
    "ag.grp.empty": "この Den で動いているメンバーはいません。",
    "ag.grp.notIn": "グループなし",
    "ag.grp.other": "その他のグループ ({n})",
    "ag.mcp.restarting": "{id} は次の待機時に同じ会話で再起動します。",
    "ag.det.label": "{id} の詳細",
    "ag.det.close": "閉じる",
    "ag.det.where": "場所",
    "ag.det.ended": "終わり方",
    "ag.det.lastLine": "最後の行",
    "ag.det.lastAsk": "最後の依頼",
    "ag.det.noAsk": "まだ依頼はありません",
    "ag.det.reading": "読み込み中…",
    "ag.det.compactions": "この会話での圧縮 {n} 回",
    "ag.det.output": "出力を表示",
    "ag.det.handoffDue": "引き継ぎが必要 ({why})",
    "ag.stoppedGroup": "停止中 ({n})",
    "ag.stoppedGroupTip":
      "実行していないエージェント。開くと詳細が表示されます。",
    "ag.bring.go": "取り込む",
    "ag.bring.done": "{id} として取り込みました",
    "ag.bring.now": "たった今",
    "ag.bring.min": "{n} 分前",
    "ag.bring.h": "{n} 時間前",
    "ap.title": "{agent}が次のことを求めています:",
    "ap.agent": "エージェント {name} ",
    "ap.noAgent": "このマシン上の何か（エージェントの識別なし）",
    "ap.noAgentWarn":
      "エージェントにこれを頼んでいなければ、拒否してください。",
    "ap.signin.title": "承認を待っているものがあります。",
    "ap.signin": "このブラウザでサインインすると、内容を確認して承認できます。",
    "ap.signin.btn": "サインイン",
    "pair.title": "このコンピューターを許可しますか?",
    "pair.what": "{device} {client} が Den にサインインしようとしています。",
    "pair.aDevice": "ブラウザー",
    "pair.local": "このコンピューター(localhost 経由)",
    "pair.help":
      "入力することで、そのコンピューターの前にいることを証明します。自分でサインインしているコンピューターだけを許可してください。",
    "pair.allow": "許可",
    "pair.allowed": "そのコンピューターはサインインしました。",
    "pair.ended":
      "そのリクエストは終了しました。そのコンピューターはページを閉じたか、すでにサインインしています。何も許可していません。",
    "pair.expired": "そのコードは期限切れです。何も許可していません。",
    "pair.close": "閉じる",
    "pair.from": "{client} から、{host} を求めています（{time}）。",
    "pair.fromNamed":
      "{client}（自称 {name}）から、{host} を求めています（{time}）。",
    "pair.fromUnseen": "{host} を求めています（{time}）。",
    "pair.fromUnseenNamed":
      "{name} と名乗り、{host} を求めています（{time}）。",
    "pair.unexpected":
      "今ほかのコンピューターでサインインしようとしていないなら、拒否してください。",
    "pair.codeLabel": "そのコンピューターに表示されているコードを入力",
    "pair.age": "{n} 分前に要求。",
    "pair.ageNow": "たった今要求。",
    "pair.fromLogin": "{time} に実行した web login から。",
    "pair.wrong":
      "そのコードは、そのコンピューターの画面のコードと一致しません。確認して、もう一度入力してください。",
    "pair.busy":
      "試行回数が多すぎます。1 分待ってから、もう一度お試しください。",
    "ap.do.workspace_create": "プロジェクト「{name}」を作成",
    "ap.do.repo_add": "{path} のリポジトリをプロジェクト「{workspace}」に追加",
    "ap.do.repo_add.new":
      "{path} のリポジトリを新しいプロジェクト「{workspace}」に追加",
    "ap.do.db_rollback_rehearse":
      "{service}（{stack}、{project}）のデータベースのロールバックを使い捨てのコピーで試しますか？",
    "ap.do.image_rollback_keep":
      "{service}（{stack}、{project}）の現在のイメージをロールバック用に残しますか？",
    "ap.do.service_try": "{service} を起動",
    "ap.do.den_restart": "Den を再起動 ({reason})",
    "ap.do.den_update": "Den を {version} に更新 ({reason})",
    "ap.do.hub_connect": "Hub のアドレスを {url} に設定",
    "ap.do.hub_connect.clear": "Hub のアドレスを消去",
    "ap.do.persona_create": "ペルソナ {name} ({id}) を追加",
    "ap.do.persona_update": "ペルソナ {id} を変更: {fields}",
    "ap.do.persona_create.project":
      "ペルソナ {name} ({id}) をプロジェクト {where} に追加",
    "ap.do.persona_update.project":
      "プロジェクト {where} のペルソナ {id} を変更: {fields}",
    "ap.do.den_pin_commit":
      "ディストリビューションの固定バージョンを Den {version} でコミット",
    "ap.do.den_sandbox_on":
      "それより前に起動した {count} 個のエージェントでエージェント サンドボックスをオンにする (それぞれ次の起動時)",
    "ap.det.den_sandbox_on.sets":
      "config/local/user.yml に agents.sandbox: on を設定します。",
    "ap.det.den_sandbox_on.next":
      "各エージェントは次の起動時にサンドボックスに入ります。いま動いているエージェントはそのまま続きます。",
    "ap.det.den_sandbox_on.off":
      "user.yml で off にしたエージェントは off のままです。",
    "ap.do.repo_clone": "{source} を {path} にクローン",
    "ap.do.project_agent_cap":
      "プロジェクト {project} のエージェント上限を設定: {from} → {to}",
    "ap.det.project_agent_cap.now": "現在: {v}",
    "ap.det.project_agent_cap.then": "変更後: {v}",
    "ap.do.project_mode":
      "プロジェクト {project} のモードを変更: {from} → {to}",
    "ap.do.agent_folder": "エージェント {agent} を {where} に移動",
    "ap.do.agent_stop": "{project} のエージェント {count} 件を停止",
    "ap.do.agent_restart": "{project} のエージェント {count} 件を再起動",
    "ap.do.embed_key_create":
      "{origin} が {project} の {agent} にメッセージを送り、状態を読めるようにする",
    "ap.do.embed_key_revoke":
      "{project} の {agent} 用の {origin} のキーを取り消す",
    "ap.det.embed_key_create.reach":
      "{origin} 自身のバックエンド用のキーを作ります。届くのは {project} の {agent} だけです: その状態と、ターンが終わった後に入力されるメッセージ。",
    "ap.det.embed_key_create.once":
      "キーは許可した後に、ここで一度だけ表示されます。Den はハッシュだけを保存します。",
    "ap.det.embed_key_create.revoke":
      "設定 › 埋め込み でいつでも取り消せます。",
    "ap.do.gate_runner_token_create":
      "CI ランナー {name} 用のゲート専用トークンを作る",
    "ap.det.gate_runner_token_create.reach":
      "CI ランナー {name} 用のトークンを作ります。このマシンのゲートスロットを頼み、更新し、返すことしかできません。Den のほかのことはできません。",
    "ap.det.gate_runner_token_create.onceAgent":
      "トークンは頼んだエージェント {agent} に一度だけ渡され、二度と表示されません。Den はハッシュだけを保存します。",
    "ap.det.gate_runner_token_create.once":
      "トークンは頼んだ人に一度だけ渡され、二度と表示されません。Den はハッシュだけを保存します。",
    "ap.det.gate_runner_token_create.revoke":
      "設定の「CI ランナーのトークン」でいつでも取り消せます。",
    "ap.do.gate_box_set": "テスト用マシン {name} を置き換え",
    "ap.do.gate_box_set.new": "テスト用マシン {name} を追加",
    "ap.do.gate_box_remove": "テスト用マシン {name} を削除",
    "ap.det.gate_box_set.adds":
      "テスト用マシン {name} を追加します。そのブラウザスロットはエージェントのゲート実行を受けます。",
    "ap.det.gate_box_set.replaces":
      "テスト用マシン {name} をこの設定で置き換えます。そのブラウザスロットはエージェントのゲート実行を受けます。",
    "ap.det.gate_box_set.ssh": "SSH: {v}",
    "ap.det.gate_box_set.ssh_port": "SSH ポート: {v}",
    "ap.det.gate_box_set.ssh_identity": "SSH 鍵ファイル: {v}",
    "ap.det.gate_box_set.playwright": "Playwright のアドレス: {v}",
    "ap.det.gate_box_set.slots": "ブラウザスロット: {v}",
    "ap.det.gate_box_set.hold_file": "保留ファイル: {v}",
    "ap.det.gate_box_set.time_scale": "時間倍率: {v}",
    "ap.det.gate_box_set.playwright_version": "Playwright のバージョン: {v}",
    "ap.det.gate_box_set.min_free_mem_mb": "最小空きメモリ (MB): {v}",
    "ap.det.gate_box_set.playwright_endpoints":
      "バージョン別の Playwright: {v}",
    "ap.det.gate_box_remove.what":
      "テスト用マシン {name} を削除します。実行中のものは最後まで動き、新しい実行は行きません。",
    "ap.do.test_person_setup":
      "テスト用インストール {id} のテスト用の人物を設定",
    "ap.det.test_person_setup.which":
      "このコンピューター上のテスト用インストール {id}（状態フォルダー {where}）。",
    "ap.det.test_person_setup.what":
      "そのライブチェックがテスト用の人物としてそこにサインインできるようになります。ほかの場所にはサインインできません。",
    "ap.do.web_url_set": "{url} をこの Den のアドレスにする",
    "ap.det.web_url_set.newHost":
      "新しいホスト: {host} はこのマシンでも Den が提供するアドレスでもありません。サインインとすべてのリンクがここを経由します。",
    "ap.det.web_url_set.now": "現在: {from}。",
    "ap.det.web_url_set.nowUnconfirmed": "現在: {from} (未確認)。",
    "ap.det.web_url_set.none": "現在: アドレスは設定されていません。",
    "ap.det.web_url_set.answers":
      "{url} は今この Den として応答します: Den がその名前経由で一回限りのトークンを問い合わせました。",
    "ap.det.web_url_set.saves":
      "設定と同じ方法で確認済みとして保存します。再起動なしで有効になり、Den は接続中の Hub に伝えます。",
    "set.ui.hub.denUrlRefused":
      "Hub はこの Den のアドレス ({url}) を受け付けませんでした: {why}",
    "ap.do.gate_runner_entry_set":
      "{repo} の CI ジョブをテストマシン {box} で実行できるようにする",
    "ap.det.gate_runner_entry_set.reach":
      "ラベル {labels} の付いた {repo} の CI ジョブを、テストマシン {box} で一度に最大 {n} 個まで実行できるようにします。",
    "ap.det.gate_runner_entry_set.change":
      "ラベル {labels} の付いた {repo} の CI ジョブをテストマシン {box} で一度に最大 {n} 個まで実行できるようにするエントリを変更します。",
    "ap.det.gate_runner_entry_set.heavy":
      "各ジョブは {box} のゲートスロットを 1 つ取るので、そこで他の重いジョブと同時には実行されません。",
    "ap.det.gate_runner_entry_set.light":
      "このジョブは軽いため、{box} のゲートスロットを取りません。",
    "ap.det.gate_runner_entry_set.route":
      "リポジトリ変数 {variable} がジョブをこのマシンへ、またはホスト型ランナーへ戻します。責任者は {owner} です。",
    "ap.det.gate_runner_entry_set.private":
      "マシンのランナーは非公開リポジトリでのみ起動します。{repo} が公開リポジトリなら、人がこのプロジェクトで公開リポジトリを許可しない限り起動しません。",
    "ap.det.gate_runner_entry_set.remove":
      "設定の「CI ランナーのエントリ」でいつでも削除できます。",
    "ap.do.host_login_agent_install":
      "{repo} のログインエージェント {label} をインストール",
    "ap.do.host_login_agent_uninstall":
      "{repo} のログインエージェント {label} を削除",
    "ap.det.login_agent.repo": "リポジトリ: {repo}",
    "ap.det.login_agent.command": "コマンド: {command}",
    "ap.det.login_agent.label": "LaunchAgent: {label}",
    "ap.det.login_agent.plist": "Plist: {plist}",
    "ap.det.login_agent.starts": "plist が起動するもの: {program}",
    "ap.det.login_agent.folder": "実行フォルダー: {folder}",
    "ap.det.login_agent.env": "設定する環境変数: {variables}",
    "ap.det.login_agent.login": "ログインのたびに実行します。",
    "ap.det.login_agent.every": "{seconds} 秒ごとに実行します。",
    "ap.det.login_agent.calendar": "plist が指定する日時に実行します。",
    "ap.det.login_agent.kept": "停止すると macOS が再び起動します。",
    "ap.det.login_agent.other": "{keys} の条件でも実行します。",
    "ap.det.login_agent.later":
      "実行されるファイルを後で変更しても、再び確認は求められません。",
    "ap.det.login_agent.checkout": "チェックアウト: {path}",
    "ap.det.login_agent.stdout": "出力を {file} に追記します",
    "ap.det.login_agent.stderr": "エラー出力を {file} に追記します",
    "ap.det.login_agent.session":
      "macOS のログイン種別が {types} のときだけ読み込みます。",
    "ap.det.login_agent.unmerged":
      "このコミットはリモートのメインブランチにないため、誰もレビューしていない可能性があります。",
    "ap.det.login_agent.commit": "コミット: {commit}",
    "ap.do.host_restart": "エージェントの手が空いたらターミナルホストを再起動",
    "ap.det.host_restart.wait":
      "ターンの途中のエージェントがいなくなるまで待ち（最大 {min} 分）、インストール済みの Den でターミナルホストを再起動します。",
    "ap.det.host_restart.resume":
      "実行中だったエージェントは元の場所から再開し、開いているターミナルは閉じます。結果はアクティビティ履歴に記録されます。",
    "ap.do.report": "{repo} にレポートを送る: {title}",
    "ap.det.report.to": "送り先: {repo}",
    "ap.det.report.pub":
      "公開リポジトリ: 本文は誰でも見られます。スクリーンショットはそこには投稿されません。送る前にシークレット、トークン、メールアドレス、IP アドレス、ストア参照は取り除かれます。",
    "ap.det.report.priv":
      "非公開リポジトリ: このリポジトリにアクセスできる人だけが見られます。",
    "ap.det.report.int":
      "内部リポジトリ: このリポジトリにアクセスできる人だけが見られます。",
    "ap.det.report.unk":
      "公開範囲が不明: このリポジトリを誰が見られるか分からないため、公開として扱います。本文は誰でも見られる可能性があります。スクリーンショットはそこには投稿されません。",
    "ap.det.report.title": "タイトル: {title}",
    "ap.det.report.addTo": "issue {n} にコメントとして追加します。",
    "ap.det.report.as":
      "あなたとして GitHub に送ります（あなたの gh サインイン）。送られる内容:",
    "ap.det.report.shot":
      "エージェントが撮ったスクリーンショット付き。マスクはされません。消去されるのは上の本文だけです。",
    "ap.det.embed_key_revoke.reach":
      "{origin} はこのキーで {agent} にメッセージを送ったり状態を読んだりできなくなります。",
    "ap.det.embed_key_revoke.held":
      "送信済みでエージェントのターンを待っているメッセージは、そのまま入力されます。",
    "ap.det.workspace_create.new":
      "「{name}」という名前の新しい空のプロジェクトです。サービスを起動できるよう、アクティブにします。",
    "ap.det.service_try.activates":
      "まずプロジェクト「{project}」をアクティブにして、動かせるようにします。",
    "ap.det.service_try.up":
      "サービスのローカルの「up」を、サービスのページの「開始」と同じように実行します。",
    "ap.det.db_rollback_rehearse.service":
      "サービス: {service}、スタック {stack}、プロジェクト {project}",
    "ap.det.db_rollback_rehearse.database":
      "データベース: ダンプから作る新しい {image} のコピー",
    "ap.det.db_rollback_rehearse.dump": "ダンプ: {path}、{size}、sha256 {sha}",
    "ap.det.db_rollback_rehearse.applies": "適用: {path}、sha256 {sha}",
    "ap.det.db_rollback_rehearse.undoes": "取り消し: {path}、sha256 {sha}",
    "ap.det.db_rollback_rehearse.builds":
      "ビルド: {folder} から {service}（ビルドはダウンロードすることがあります。実行するコピーは外部に接続できません）",
    "ap.det.db_rollback_rehearse.starts":
      "次に起動: {service} の現在のイメージ {image}（パスワードを含む設定のまま）",
    "ap.det.db_rollback_rehearse.health":
      "ヘルスチェック: サービス自身のチェックです。パスワードの一部を含むことがあるため、コマンドは表示しません。",
    "ap.det.db_rollback_rehearse.role":
      "変更とその取り消しはデータベースロール {role} で実行します",
    "ap.det.db_rollback_rehearse.apart":
      "実行中は隔離: 外に出られない専用のプライベートネットワーク、公開ポートなし、スタックのボリュームは使いません",
    "ap.det.db_rollback_rehearse.after":
      "終了後: この試行が作ったものだけを削除します。制限時間は {minutes} 分です。",
    "ap.det.image_rollback_keep.service":
      "サービス: {service}、スタック {stack}、プロジェクト {project}",
    "ap.det.image_rollback_keep.image": "実行中のイメージ: {image}",
    "ap.det.image_rollback_keep.tag": "新しいタグ: {tag}",
    "ap.det.image_rollback_keep.keeps":
      "再起動はしません。Den は {service} のロールバック用イメージを新しい順に {count} 個残します。",
    "ap.det.image_rollback_keep.removes": "削除: {tag}",
    "ap.det.service_try.command": "コマンド: {command}",
    "ap.det.service_try.reports":
      "Den は終了コードと出力の最後の数行を伝えます。",
    "ap.det.den_restart.restart":
      "Den はいったん止まり、同じアドレスで、いまインストールされているバージョンのまま再び起動します。",
    "ap.det.den.carryOn":
      "エージェントとターミナルはそのまま続きます。開いているページは再接続します。",
    "ap.det.den_restart.pull":
      "まず Den はディストリビューションの最新の設定を取り込みます (fast-forward のみ)。",
    "ap.det.den_restart.told":
      "頼んだエージェントには、Den が戻ったときに知らせます。",
    "ap.det.den_update.latest":
      "Den はこのディストリビューション用の最新バージョンを npm から取得し、doctor で確認してから、そのバージョンで再起動します。",
    "ap.det.den_update.version":
      "Den はこのディストリビューション用のバージョン {version} を npm から取得し、doctor で確認してから、そのバージョンで再起動します。",
    "ap.det.den_update.rollback":
      "新しいバージョンが時間内に起動しなければ、Den は自動でいまのバージョンに戻り、その理由を伝えます。",
    "ap.det.repo_clone.fromBranch": "元: {source}、ブランチ {branch}。",
    "ap.det.repo_clone.from": "元: {source}、既定のブランチ。",
    "ap.det.repo_clone.gh":
      "あなたの gh のログインで行います（GitHub のリポジトリ）。",
    "ap.det.repo_clone.git":
      "git とあなた自身の認証情報で行います（GitHub ではないので gh は使いません）。",
    "ap.det.repo_clone.into":
      "先: {path}（新しいフォルダーです。既にあるものは何も変わりません）。",
    "ap.det.repo_clone.then":
      "その後、エージェントがマニフェストを下書きし（manifest_draft）、追加を頼みます（repo_add）。どちらも改めてあなたに確認します。",
    "ap.det.agent_import.what":
      "プロジェクト: {project}。ペルソナ: {persona}。",
    "ap.det.agent_import.whatRuntime":
      "プロジェクト: {project}。ペルソナ: {persona}。ランタイム: {runtime}。",
    "ap.det.agent_import.goesOn":
      "会話は Den のエージェントとして、動いていたフォルダーで、Den のトークン・フック・ガードのもとで続きます。",
    "ap.det.agent_import.refused":
      "別のターミナルでまだ開いているか、すでにエージェントが続けている場合は断られます。",
    "ap.det.approval_policy.now": "現在: {v}。",
    "ap.det.approval_policy.nowNone": "現在: なし。",
    "ap.det.approval_policy.then": "変更後: {v}。",
    "ap.det.approval_policy.thenNone": "変更後: なし。",
    "ap.det.approval_policy.person":
      "承認ポリシーを「許可」なしで変えられるのは人だけです。エージェントは必ず確認を求めます。",
    "ap.det.pr_close.what": "リポジトリ: {repo}。プルリクエスト: {pr}。",
    "ap.det.pr_close.comment": "Den は次のコメントを付けて閉じます: {comment}",
    "ap.det.pr_close.nothing": "何もマージされず、ブランチも削除されません。",
    "ap.det.hub_connect.set": "Hub のアドレス: {was} → {url}。",
    "ap.det.hub_connect.setNew": "Hub のアドレス: なし → {url}。",
    "ap.det.hub_connect.clear":
      "Hub のアドレス {was} を消します。この Den は Hub を使わなくなります。",
    "ap.det.hub_connect.leave":
      "Den はまず、いま使っている Hub との接続を切り、その Hub に鍵を取り消してもらいます。",
    "ap.det.hub_connect.restart":
      "その後 Den が再起動し、エージェントは次に再起動したときに Hub のツールを使えるようになります。",
    "ap.det.hub_connect.connect":
      "その後、設定 › Hub で接続します。そこで「接続」を押すと Hub にサインインします。",
    "ap.det.hub_connect.keep":
      "{url} にサインインするまで、Den は {was} とそのキーを使い続けます。",
    "ap.det.hub_connect.signin":
      "許可すると {url} のサインインが開きます。その Hub が応答したら Den はそちらに切り替わり、{was} はキーを無効にします。失敗した場合、Den は {was} のままで、理由を伝えます。",
    "ap.det.den_pin_commit.pr":
      "Den は package.json と package-lock.json をブランチ den/pin-{version} にコミットし、プルリクエストを開きます。",
    "ap.det.den_pin_commit.push":
      "Den は package.json と package-lock.json をコミットし、ブランチの upstream にプッシュします。",
    "ap.det.den_pin_commit.only":
      "ディストリビューションのフォルダーのほかのものはコミットしません。",
    "ap.det.persona.copy":
      "ファイル: このペルソナのあなた用コピー。Den の更新では変わりません",
    "ap.det.persona.local":
      "ファイル: このマシン自身のペルソナ（プロジェクトとは共有しません）",
    "ap.det.persona.newFile":
      "ファイル: {file}（新規。プロジェクトのほかの Den にも届くようコミットしてください）",
    "ap.det.persona.changedFile":
      "ファイル: {file}（変更あり。プロジェクトのほかの Den にも届くようコミットしてください）",
    "ap.det.persona.name": "名前: {v}",
    "ap.det.persona.role": "役割: {v}",
    "ap.det.persona.category": "カテゴリ: {v}",
    "ap.det.persona.description": "説明: {v}",
    "ap.det.persona.runtime": "ランタイム: {v}",
    "ap.det.persona.runtimeModel":
      "ランタイム: {v}、モデル {model}（{version}）",
    "ap.det.persona.mode": "モード: {v}",
    "ap.det.persona.commands": "許可するコマンド: {v}",
    "ap.det.persona.commandsNone": "許可するコマンド: なし",
    "ap.det.persona.instructions": "指示:",
    "ap.det.asWritten": "{v}",
    "ap.det.persona.field": "{field}: {v}",
    "ap.det.persona.fieldNone": "{field}: なし",
    "ap.det.persona.asItWillRead": "変更後の内容:",
    "ap.det.agent_create.persona": "ペルソナ: {v}",
    "ap.det.agent_create.project": "プロジェクト: {v}",
    "ap.det.agent_create.folder": "フォルダー: {v}",
    "ap.det.agent_create.runtime": "ランタイム: {v}",
    "ap.det.agent_create.mode": "モード: {mode}（プロジェクトのモード: {cap}）",
    "ap.det.agent.who": "エージェント: {agent}、プロジェクト {project}",
    "ap.det.agent.sandboxOff":
      "{id} はサンドボックスの外で始まります: config/local/user.yml の agents.{id}.sandbox が off です。",
    "ap.det.agent.sandboxOffAll":
      "ここのエージェントはサンドボックスの外で始まります (agents.sandbox: off)。このエージェントも同じです。",
    "ap.det.agent.whoId":
      "エージェント: {agent}（{id}）、プロジェクト {project}",
    "ap.det.agent_folder.from": "移動元: {v}",
    "ap.det.agent_folder.to": "移動先: {v}",
    "ap.det.agent_folder.running":
      "動作中です。Den はいったん止めて移動し、そこで新しく起動します（新しい会話になり、前の会話は履歴に残ります）。",
    "ap.det.agent_folder.stopped":
      "停止中で、そのままです。次に起動するときは、そこで新しい会話になります。",
    "ap.det.agent_folder.self":
      "頼んだのはこのエージェントです。あなたが許可すると止まり、あなたへの返答もそこで終わります。",
    "ap.det.agent_stop.reason": "理由: {v}",
    "ap.det.agent_stop.stopped": "すでに停止しています。",
    "ap.det.agent_stop.midturn":
      "ターンの途中です: ターンが終わると Den が停止します。",
    "ap.det.agent_stop.prompt":
      "プロンプトの応答待ちです: Den はいますぐ停止します。",
    "ap.det.agent_stop.idle": "待機中です: Den が今すぐ停止します。",
    "ap.det.agent_stop.remove":
      "停止後にそれぞれ削除されます: 履歴は監査に残ります。",
    "ap.det.agent_stop.resumable": "それぞれ再開できます: 削除ではありません。",
    "ap.det.agent_stop.self":
      "この一覧には依頼したエージェント自身が含まれます: それも停止し、あなたへの返答はそこで終わります。",
    "ap.det.agent_restart.reason": "理由: {v}",
    "ap.det.agent_restart.stopped": "停止しています: 再起動では起動しません。",
    "ap.det.agent_restart.midturn":
      "ターンの途中です: ターンが終わったら Den が再起動します。",
    "ap.det.agent_restart.idle": "待機中です: Den が今すぐ再起動します。",
    "ap.det.agent_restart.conversation": "それぞれ会話は引き継がれます。",
    "ap.det.agent_mode.loosens":
      "これにより、{agent} はあなたに確認せずに動けるようになります。",
    "ap.det.agent_mode.now": "現在: 独自のモード、{mode}",
    "ap.det.agent_mode.then": "変更後: プロジェクトに従う、{mode}",
    "ap.det.agent_mode.running":
      "動作中です。Den はこのターンの後、同じ会話のまま {mode} で再起動します。",
    "ap.det.agent_mode.stopped": "停止中です。次は {mode} で起動します。",
    "ap.do.den_env_hold_on":
      "以前に起動した {count} 件のエージェントから、秘密らしい変数を外す (それぞれ次の起動時): {names}",
    "ap.do.den_env_allow_keep":
      "{names} をすべてのエージェントに残し、以前に起動した {count} 件のエージェントから残りを外す",
    "ap.det.den_env_hold_on.sets":
      "config/local/user.yml に agents.env_hold_existing: true を設定します。",
    "ap.det.den_env_hold_on.next":
      "各エージェントは次の起動時に失います。いま動いているものはそれまで保持します。",
    "ap.det.den_env_hold_on.allow":
      "agents.env_allow で残す名前はそのままです。",
    "ap.det.den_env_allow_keep.adds":
      "config/local/user.yml の agents.env_allow に {names} を追加します。ここのすべてのエージェントが受け取ります。",
    "ap.det.den_env_allow_keep.on":
      "agents.env_hold_existing: true を設定します。ほかの秘密らしい変数は、各エージェントの次の起動時に外されます。",
    "ap.det.agent_sandbox_set.self":
      "{agent} が自分自身のために求めています: 自分のサンドボックスを {value} にしたいとしています。",
    "ap.det.agent_sandbox_set.on":
      "{agent} をサンドボックスに戻します: Den のファイルは再び読み取り専用になります。",
    "ap.det.agent_sandbox_set.off":
      "{agent} をサンドボックスの外に出します: Den のファイルに書き込めるようになり、サンドボックスが止めているものにも届きます。",
    "ap.det.agent_sandbox_set.why": "理由: {why}",
    "ap.det.agent_sandbox_set.writes":
      "Den は config/local/user.yml に agents.{id}.sandbox: {value} だけを書き込みます。ほかは変えません。",
    "ap.det.agent_sandbox_set.running":
      "実行中です: Den はターンの後、同じ会話のまま、変更を入れて再起動します。",
    "ap.det.agent_sandbox_set.stopped":
      "停止中です: 次の起動で変更が入ります。",
    "ap.det.agent_read_allow.what":
      "{agent}（プロジェクト {project}）が {path} を読めるようになります。",
    "ap.det.agent_read_allow.then":
      "読めるように、ターンの後で同じ会話のまま再起動します。{settings}からいつでも削除できます。",
    "ap.det.agent_read_allow.stopped":
      "停止中です: 次の起動で変更が入ります。{settings}からいつでも削除できます。",
    "ap.do.agent_read_allow": "{agent}: {path} を読む",
    "ap.do.agent_sandbox_set": "{agent}: サンドボックスに戻す",
    "ap.do.agent_sandbox_set.loosens": "{agent} をサンドボックスの外に出す",
    "ap.det.setting_change.widens":
      "エージェントにできることが広がります。あなた自身の「許可」でのみ実行されます。",
    "ap.det.setting_change.key": "設定: {key}",
    "ap.det.setting_change.now": "現在: {value}",
    "ap.det.setting_change.nowDefault": "現在: {value}（Den の既定値）",
    "ap.det.setting_change.nowDen": "現在: {value}（den.yml の値）",
    "ap.det.setting_change.new": "新しい値: {value}",
    "ap.det.setting_change.why": "理由: {why}",
    "ap.det.gate_settings_set.change": "{key}: {from} → {to}",
    "ap.det.gate_settings_set.why": "理由: {why}",
    "ap.det.gate_settings_set.writes":
      "Den はこれらをゲートのフォルダの settings.json に、ゲートのロックを取って書き込みます。そこにある他のものは変えません。",
    "ap.det.setting_change.by": "依頼元: {agent}",
    "ap.det.setting_change.writes":
      "Den は config/local/user.yml の {key} だけを書き換え、先にファイルのコピーを残し、変更を監査に記録します。",
    "ap.det.setting_change.restart":
      "Den は起動時にこれを読みます。Den の再起動後に反映されます（den_restart_server）。",
    "ap.det.setting_change.atOnce": "すぐに反映されます。",
    "ap.det.setting_change.atAgentStart":
      "エージェントが次に起動するときに反映されます。今すぐ反映するには、実行中の次のエージェントを「停止」してから「再開」してください: {agents}。",
    "ap.det.setting_change.atAgentStartNone":
      "エージェントが次に起動するときに反映されます。いま実行中のエージェントはありません。",
    "ap.do.setting_change": "{key} を変更: {now} → {value}",
    "ap.do.setting_change.loosens":
      "エージェントにできることが広がります: {key}: {now} → {value}",
    "ap.do.gate_settings_set": "テスト枠の設定を変更: {keys}",
    "ap.do.gate_settings_set.loosens":
      "エージェントにできることが広がります: テスト枠の設定 {keys}",
    "ap.do.agent_mode": "{agent}: {from} → プロジェクトに従う ({to})",
    "ap.do.agent_mode.loosens":
      "{agent} があなたに確認せずに動けるようになります: {from} → プロジェクトに従う ({to})",
    "ap.pm.warn":
      "これにより {project} のエージェントはあなたに確認せずに動作します。",
    "ap.pm.project": "プロジェクト: {project}",
    "ap.do.hub_project_create":
      "プロジェクト {project} のために Hub プロジェクト「{name}」の作成を Hub に依頼",
    "ap.hc.project": "プロジェクト: {project}",
    "ap.hc.name": "Hub での名前: {name}",
    "ap.hc.owner":
      "Hub のオーナーが Hub で許可します。許可されると Den がプロジェクトをリンクします。",
    "ap.do.hub_link":
      "プロジェクト {project} を Hub プロジェクト {hub} にリンク",
    "ap.hl.project": "プロジェクト: {project}",
    "ap.hl.now": "現在: {hub}",
    "ap.hl.nowNone": "現在: Hub プロジェクトにリンクされていません",
    "ap.hl.then": "変更後: {hub}",
    "ap.hl.filed":
      "エージェントの Hub での作業は、次の呼び出しからそこに記録されます。",
    "ap.do.state_folder_own":
      "このインストールに専用の状態フォルダーを用意する",
    "ap.sf.new":
      "共有フォルダーの隣に、このインストール用の新しい空の状態フォルダーを作ります。",
    "ap.sf.empty":
      "何もコピーも移動もしません。エージェント、サインイン、履歴はもう一方のコピーに残り、この Den には再度サインインします。",
    "ap.sf.other": "もう一方のコピーは共有フォルダーをそのまま使い続けます。",
    "ap.sf.restart":
      "Den は専用フォルダーで再起動し、{hub} への接続を続けます。",
    "ap.sf.restartNone": "Den は専用フォルダーで再起動します。",
    "hub.sf.shared":
      "このコンピューター上の別の Den のコピーがこのインストールの状態フォルダーを共有しており、別の Hub に接続しています。",
    "hub.sf.offer": "このインストールに専用の状態フォルダーを用意する",
    "hub.sf.allow":
      "ダイアログで許可してください。Den は再起動し、接続を続けます。",
    "ap.pm.now": "現在: {mode}",
    "ap.pm.then": "変更後: {mode}",
    "ap.pm.thenNone":
      "変更後: なし (エージェントはインストールのモード、なければペルソナのモードで起動します)",
    "ap.pm.switch":
      "新しいエージェントはこのモードで起動します。実行中のエージェントは今のターンの後、同じ会話のまま切り替わります。",
    "ap.pm.own": "これらは独自のモードを保ち、プロジェクトに従いません: {list}",
    "ap.pm.follow":
      "さらに、これらをプロジェクトに従わせます: 独自のモードは消去されます。",
    "ap.do.verify_run": "プロジェクト {project} の {env} で確認を実行: {list}",
    "ap.vr.scope.changed":
      "範囲: 変更分(スモークと、前回の結果以降にファイルが変わったチェック)。",
    "ap.vr.scope.all": "範囲: この環境のすべて。",
    "ap.vr.scope.chosen": "範囲: 名前で選んだチェック。",
    "ap.vr.mod.enforced": "{module}({kind}): 強制",
    "ap.vr.mod.declared-read-only": "{module}({kind}): 読み取り専用と宣言",
    "ap.vr.mod.reads-code-only": "{module}({kind}): コードのみ読む",
    "ap.vr.mod.declared-by-service": "{module}({kind}): サービスが宣言",
    "ap.vr.cant.environment":
      "{module} はここでは実行できません: 実行先は {envs} だけです。",
    "ap.vr.cant.production":
      "{module} はまだ本番で実行できません: 本番での有効化は今後の Den で入ります。",
    "ap.vr.cant.production-declared":
      "{module} は本番の予定実行から外れます: Den はコマンドを読み取り専用に保てないため、本番ではスモークチェックとコードのスキャンだけが実行されます。",
    "ap.vr.cant.adapter-later":
      "{module} はまだ実行できません: そのアダプター({adapter})は今後の Den で入ります。",
    "ap.vr.cant.no-health-url":
      "{module} はここでは実行できません: {env} のヘルスURLがありません。",
    "ap.vr.once":
      "この許可は今回の実行だけに有効です。許可するまで何も実行しません。",
    "ap.own.h":
      "これらのエージェントは独自のモードを保ち、プロジェクトに従いません:",
    "ap.own.item": "{agent} (独自のモード: {mode})",
    "ap.own.follow": "これらもプロジェクトに従わせる",
    "ap.res.following": "今プロジェクトに従うもの: {list}。",
    "ap.res.own": "独自のモードを保つもの: {list}。",
    "ap.do.project_mode.loosens":
      "これにより {project} のエージェントはあなたに確認せずに動作します。プロジェクト {project} のモードを変更: {from} → {to}",
    "ap.do.agent_create":
      "エージェント {name} ({persona}) を {where} で起動、モード {mode}",
    "ap.do.service_try.activates":
      "{service} を起動 ({workspace} を有効にします)",
    "ap.says": "エージェントのコメント:",
    "ap.review": "確認",
    "ap.hide": "詳細を隠す",
    "ap.later": "あとで",
    "ap.deny": "拒否",
    "ap.allow": "許可",
    "ap.waits": "許可するまで何も変わりません。{time} まで待ちます。",
    "ap.more": "ほかに {n} 件が待機中",
    "ap.failed": "実行しましたが失敗しました: {error}",
    "ap.done": "完了: {what}",
    "ag.new.note":
      "プロジェクトのフォルダーで開始します。ペインを閉じても実行は続きます。",
    "ag.new.started": "{w} で {p} を開始しました",
    "pm.ask": "すべて確認する",
    "pm.edits": "ワークツリー内の編集を自動承認",
    "pm.auto": "自動モード",
    "pm.all": "すべて自動承認",
    "pm.tag.ask": "すべて確認",
    "pm.tag.edits": "編集を自動承認",
    "pm.tag.auto": "自動モード",
    "pm.tag.all": "すべて自動承認",
    "pm.name.ask": "確認",
    "pm.name.edits": "編集",
    "pm.name.auto": "自動",
    "pm.name.all": "すべて",
    "ag.mode.tag": "モード: {m}",
    "ag.mode.own": "モード: {m} (独自の設定から)",
    "ag.mode.ownNot": "モード: {m} (独自の設定から、プロジェクト: {p})",
    "ag.mode.drift": "設定は {want}。再起動するまで {running} で動きます。",
    "ag.mode.apply": "再起動して反映",
    "ag.mode.applyName": "{id} を今すぐ再起動してモードを反映",
    "ag.mode.applied": "{id} は同じ会話のまま {m} で再起動します。",
    "ag.mode.from": "モード: {m} ({src}から)",
    "ag.mode.src.own": "独自の設定",
    "ag.mode.src.project": "プロジェクト",
    "ag.mode.src.install": "Den 全体の既定",
    "ag.mode.src.persona": "ペルソナ",
    "ag.mode.src.default": "Den の組み込みの既定",
    "ag.mode.item": "モード: {m}",
    "ag.mode.menu": "{id} のモード",
    "ag.packs.item": "スキルパック: {v}",
    "ag.packs.menu": "{id} のスキルパック",
    "ag.packs.default": "インストールの既定",
    "ag.packs.off": "オフ",
    "ag.packs.on": "オン",
    "ag.packs.set":
      "{id} のスキルパックを設定しました。ターンの後、同じ会話のまま再起動します。",
    "ag.mode.pick": "{id} のモードを変更",
    "ag.mode.follow": "プロジェクトに従う",
    "ag.mode.setS":
      "{id}: {m} (独自の設定)。次のアイドル時に Den が再起動して適用します。",
    "ag.mode.setStopped": "{id}: {m} (独自の設定)。次の起動時に適用されます。",
    "ag.mode.followS":
      "{id} はプロジェクトに従うようになりました: {m}。次のアイドル時に Den が再起動して適用します。",
    "ag.mode.followStopped":
      "{id} はプロジェクトに従うようになりました: {m}。次の起動時に適用されます。",
    "set.workspace.agents_mode":
      "エージェントのモード: このプロジェクト (Den 全体の既定を上書き)",
    "set.workspace.agents_mode.d":
      "このプロジェクトのエージェントが動くモードで、Den 全体の既定より優先されます。優先順位: エージェント独自の設定、次にプロジェクト、次に Den 全体の既定、最後にペルソナ。下に各エージェントのモードとその出どころを示します。変更は実行中のエージェントにもターンの後で自動的に届きます。",
    "set.workspace.agent_reads": "各エージェントがほかに読めるもの",
    "set.workspace.agent_reads.d": "サンドボックス内のエージェントは、このプロジェクトの主なフォルダーを読みます。ここにフォルダーを追加すると、そのエージェントも読めるようになります。Den 自身のファイル、鍵、シークレットは追加できません。エージェントはこのプロジェクトのすべてのワークツリーを読めます。",
    "reads.none": "なし",
    "reads.count": "{n} 件を許可",
    "reads.coach": "{when} にあなたが許可（Coach から）",
    "reads.person": "{when} にあなたが追加",
    "reads.remove": "削除",
    "reads.removeL": "{agent} から {path} を削除",
    "reads.addL": "{agent} のフォルダーを追加",
    "reads.path": "フォルダーまたはファイル",
    "reads.add": "フォルダーを追加…",
    "set.workspace.mcp_servers": "エージェントの追加 MCP: このプロジェクト",
    "set.workspace.mcp_servers.d":
      "このプロジェクトのエージェントが Den と Hub のものに加えて使う HTTP の MCP(名前とアドレス)。bearer は呼び出しのたびにインストールのシークレットストアから読まれ、表示されることはありません。ここで変更や削除もできます。エージェントは追加、変更、削除を求めることができ、あなたが許可します。",
    "pmcp.none": "このプロジェクトのエージェントに追加の MCP はありません。",
    "set.workspace.event_feeds": "アプリのイベントフィード: このプロジェクト",
    "set.workspace.event_feeds.d":
      "このプロジェクトのアプリが自分のストリームで 1 つのエージェントに送るイベントです。未読があると、Den はエージェントが待機中のときに短い 1 行を入力します。ターンの途中には入力しません。エージェントはそのあとで読みます。各フィードは接続しているかと最後のイベントの時刻を示します。ここで追加や削除ができ、エージェントも追加や削除を求めることができます。bearer はシークレットの名前で、値ではありません。",
    "set.embed.feed_max_streams": "同時に読むアプリフィード",
    "set.embed.feed_max_streams.d":
      "Den が全プロジェクトで同時に読むアプリのイベントフィードの最大数です。超えたフィードは読まれず、そのプロジェクトの通知でお知らせします。",
    "set.embed.feed_event_max_kb": "アプリフィードのイベントの最大サイズ",
    "set.embed.feed_event_max_kb.d":
      "アプリフィードがエージェントのために保存するイベントの最大サイズです。それより大きいものは、データなしで届いたことを示すメモとして保存され、プロジェクトの通知でお知らせします。",
    "set.embed.feed_events_per_minute":
      "アプリフィードの 1 分あたりのイベント数",
    "set.embed.feed_events_per_minute.d":
      "Den が 1 つのアプリフィードから 1 分間に読むイベント数です。超えた分は許される速さで読み、プロジェクトの通知でお知らせします。",
    "feed.none": "このプロジェクトにはアプリのイベントフィードがありません。",
    "feed.row": "{name} から {agent} へ: {url}",
    "feed.last": "最後のイベント {time}。",
    "feed.noEvents": "まだイベントはありません。",
    "set.embed.feed_keep_events": "1 つのアプリフィードが保存するイベント数",
    "set.embed.feed_keep_events.d":
      "Den が 1 つのアプリフィードのために保存するイベントの最大数です。超えると古いものから消え、未読のものが消えたときはプロジェクトの通知でお知らせします。",
    "set.embed.feed_read_max_kb": "1 回の読み取りのアプリフィードデータ",
    "set.embed.feed_read_max_kb.d":
      "エージェントが 1 回の読み取りで受け取るイベントデータの最大量です。残りは次の読み取りで受け取ります。",
    "set.embed.feed_list_timeout": "アプリフィードの一覧の待ち時間",
    "set.embed.feed_list_timeout.d":
      "切断後の抜けを埋めるアプリのイベント一覧を Den が待つ時間です。過ぎると後でもう一度試します。",
    "set.embed.feed_list_max_mb": "アプリフィードの一覧の最大サイズ",
    "set.embed.feed_list_max_mb.d":
      "Den がアプリから一度に読むイベント一覧の最大サイズです。それより大きい応答は断り、後でもう一度試します。",
    "set.embed.paste_max_kb": "エージェントに一度に入力する最大テキスト",
    "set.embed.paste_max_kb.d":
      "Den がエージェントに一度に入力するテキストの最大量です (Hub のコメント、転送メッセージ、アプリフィードの行)。残りは次に入力します。",
    "feed.unread": "未読: {n}。",
    "bell.m.appFeed.dropped":
      "{agent} のアプリフィード {name}: 保存数の上限のため未読のイベントが消えました。",
    "feed.add": "フィードを追加",
    "feed.name": "名前",
    "feed.agent": "エージェント",
    "feed.url": "ストリームのアドレス",
    "feed.bearer": "bearer(secrets.refs の名前)",
    "feed.bearerNone": "なし",
    "feed.noAgents":
      "このプロジェクトにはまだエージェントがいません。エージェントを起動してから、そのフィードを追加してください。",
    "feed.addW": "フィードを追加しています…",
    "feed.addS": "追加しました。",
    "feed.addF": "フィードを追加できませんでした。",
    "feed.remove": "削除",
    "feed.removeL": "フィード {name} を削除",
    "feed.rmT": "フィードを削除しますか?",
    "feed.rmAsk":
      "プロジェクト {project} からフィード {name} を削除しますか? Den はそのストリームを閉じ、{agent} にはもう 1 行も届きません。",
    "feed.rmW": "フィードを削除しています…",
    "feed.rmS": "削除しました。",
    "feed.rmF": "フィードを削除できませんでした。",
    "ap.do.project_event_feed_add":
      "プロジェクト {project} の {agent} 向けにイベントフィード {name}({url})を追加",
    "ap.do.project_event_feed_remove":
      "プロジェクト {project} からイベントフィード {name} を削除",
    "ap.feed.warn":
      "Den は {url} を開き、未読のイベントがあると {agent} に短い 1 行を入力します。",
    "ap.feed.feed": "フィード: {name}({agent} 向け)",
    "ap.feed.bearer":
      "bearer: 接続のたびに secrets.refs.{ref} から読みます。表示されることも、エージェントのファイルに書かれることもありません。",
    "ap.feed.noBearer":
      "bearer なし: ストリームは Authorization ヘッダーなしで開かれます。",
    "ap.feed.removeWarn":
      "Den はフィード {name} を閉じます。そのエージェントにはもう 1 行も届きません。",
    "feed.problems": "読めない agents.event_feeds の項目: {n}。",
    "feed.failed":
      "このプロジェクトのアプリのイベントフィードを読めませんでした。",
    "feed.st.connecting": "接続中",
    "feed.st.connected": "接続済み",
    "feed.st.retrying": "再試行中",
    "feed.st.no_secret": "bearer がシークレットストアにありません",
    "feed.st.over_limit": "読んでいません: フィード数の上限を超えています",
    "feed.st.no_agent":
      "読んでいません: このプロジェクトにそのエージェントはいません",
    "feed.st.stopped": "停止",
    "bell.m.appFeed.no_secret":
      "{agent} のアプリフィード {name}: bearer をシークレットストアから読めません。Den は再試行を続けます。",
    "bell.m.appFeed.rejected":
      "{agent} のアプリフィード {name}: アプリが Den のリクエストを拒否しました。Den は再試行を続けます。",
    "bell.m.appFeed.too_big":
      "{agent} のアプリフィード {name}: イベントがサイズの上限を超えました。エージェントにはデータなしで届いたことを伝えました。",
    "bell.m.appFeed.over_rate":
      "{agent} のアプリフィード {name}: 速さの上限を超えています。イベントは待ち、許される速さで入力されます。",
    "bell.m.appFeed.over_streams":
      "{agent} のアプリフィード {name}: 同時に読むフィードの上限を超えているため読んでいません。",
    "pmcp.row": "{name}: {url}",
    "pmcp.failed": "このプロジェクトの MCP を読み込めませんでした。",
    "pmcp.edit": "変更",
    "pmcp.editL": "{name} を変更",
    "pmcp.remove": "外す",
    "pmcp.removeL": "{name} を外す",
    "pmcp.url": "アドレス",
    "pmcp.bearer": "bearer",
    "pmcp.bearerKeep": "secrets.refs の名前 (空欄なら今のまま)",
    "pmcp.noBearer": "bearer なし",
    "pmcp.save": "保存",
    "pmcp.cancel": "キャンセル",
    "pmcp.rmT": "MCP を外しますか?",
    "pmcp.rmAsk":
      "{name} をプロジェクト {project} のエージェントから外しますか? 次の起動または再開時にそのツールを使えなくなります。",
    "pmcp.rmW": "MCP を外しています…",
    "pmcp.rmS": "外しました。",
    "pmcp.rmF": "MCP を外せませんでした。",
    "ap.do.project_mcp_add":
      "MCP {name} ({url}) をプロジェクト {project} のエージェントに追加",
    "ap.mcp.warn":
      "{project} のエージェントに新しいツールを与え、その呼び出しを {url} に送ります。",
    "ap.mcp.server": "MCP: {name}({url})",
    "ap.mcp.bearer":
      "Bearer: 呼び出しのたびに secrets.refs.{ref} から読みます。エージェントのファイルや環境には書かれません。",
    "ap.mcp.noBearer":
      "bearer なし: 呼び出しに Authorization ヘッダーは付きません。",
    "ap.mcp.next":
      "{project} のエージェントは次の起動または再開時にこれを使えます。",
    "ap.do.project_mcp_remove":
      "MCP {name} ({url}) をプロジェクト {project} のエージェントから外す",
    "ap.do.project_mcp_update":
      "プロジェクト {project} のエージェントの MCP {name} を変更 (変更後 {url})",
    "ap.mcp.removeWarn":
      "{project} のエージェントは次の起動または再開時に {name} のツールを使えなくなります。",
    "ap.mcp.urlChange": "MCP {name}: {from} から {to} へ",
    "crit.off":
      "オフ: エージェントは上の「エージェントの書き込み」の設定に従います。",
    "crit.dflt": "{n} 件はすべてのプロジェクトでオンです。",
    "crit.dfltOne": "1 件はすべてのプロジェクトでオンです。",
    "crit.dfltNone": "すべてのプロジェクトでオンのものはありません。",
    "crit.fromAll": "すべてのプロジェクトでオン",
    "crit.setHere": "ここで設定",
    "crit.w.alsoAll": "すべてのプロジェクトでも見守り中: {names}。",
    "crit.w.tag.project": "プロジェクト",
    "crit.w.tag.repo": "リポジトリ",
    "crit.w.tag.service": "サービス",
    "crit.w.tag.persona": "ペルソナ",
    "crit.w.tag.agent": "エージェント",
    "crit.w.add": "追加",
    "crit.w.none": "まだありません",
    "crit.w.projects": "プロジェクト",
    "crit.w.repos": "リポジトリ",
    "crit.w.services": "サービス",
    "crit.w.personas": "ペルソナ",
    "crit.w.agents": "エージェント",
    "crit.g.projects": "プロジェクトとリポジトリ",
    "crit.g.agents": "エージェントとペルソナ",
    "crit.g.den": "Den 本体",
    "crit.g.tests": "テスト実行とテスト機",
    "crit.g.keys": "アプリ用のキー",
    "crit.k.workspace_create": "プロジェクトを作成",
    "crit.k.repo_add": "プロジェクトにリポジトリを追加",
    "crit.k.repo_clone": "リポジトリをクローン",
    "crit.k.project_mode": "プロジェクトのエージェントモードを変更",
    "crit.k.project_agent_cap": "プロジェクトで動くエージェント数を変更",
    "crit.k.project_mcp_add": "プロジェクトに MCP を追加",
    "crit.k.project_mcp_update": "プロジェクトの MCP を変更",
    "crit.k.project_mcp_remove": "プロジェクトの MCP を外す",
    "crit.k.project_event_feed_add": "アプリのイベントフィードを追加",
    "crit.k.project_event_feed_remove": "アプリのイベントフィードを削除",
    "crit.k.hub_project_create": "Hub にプロジェクトを作成",
    "crit.k.hub_link": "プロジェクトを Hub にリンク",
    "crit.k.db_rollback_rehearse": "データベースのロールバックを試す",
    "crit.k.image_rollback_keep": "ロールバック用イメージを残す",
    "crit.k.service_try": "サービスを試す",
    "crit.k.verify_run": "環境に対してチェックを実行",
    "crit.k.pr_close": "プルリクエストを閉じる",
    "crit.kind.head": "書き込みの種類ごと",
    "crit.kind.fold": "{group} · {n} 種類 · ここで設定 {set} · 常に確認 {locked}",
    "crit.kind.o.ask": "先に確認する",
    "crit.kind.o.auto": "そのまま実行",
    "ap.dontAsk.coversHead": "次からはそのまま実行:",
    "ap.dontAsk.inOwn": "{project} では（このプロジェクト独自の設定があるため）",
    "ap.dontAsk.group": "{group}の設定の変更",
    "ap.dontAsk.linkIn": "設定 › {project} › {kind} で変える",
    "ap.group.limits": "上限とパフォーマンス",
    "ap.group.look": "外観とレイアウト",
    "ap.group.integrations": "連携",
    "ap.group.network": "ネットワークとアクセス",
    "ap.group.agent_powers": "エージェントの権限",
    "bell.m.dontAskGroup": "「{group}」の設定の変更は、もう確認しません。すべてのプロジェクトで、そのまま実行します。",
    "bell.m.dontAskFailedGroup": "「{group}」の設定の変更の「次からはそのまま実行」を保存できませんでした: {error}。次回も確認します。",
    "crit.kind.foldNone": "{group} · {n} 種類 · {locked} 件は常に確認",
    "crit.kind.followProject": "このプロジェクトの選択に従う",
    "crit.kind.same": "上の選択に従います。",
    "crit.kind.sameProject": "このプロジェクトの選択に従います。",
    "crit.kind.still.project_mode": "ゆるいモードへの変更は引き続き確認します。",
    "crit.kind.still.project_agent_cap": "数を増やす変更は引き続き確認します。",
    "crit.kind.still.agent_mode": "ゆるいモードへの変更は引き続き確認します。",
    "crit.kind.still.agent_sandbox_set": "エージェントをサンドボックスの外に出すときは引き続き確認します。",
    "crit.kind.still.agent_read_allow": "プロジェクト外の読み取りは引き続き確認します。",
    "crit.kind.still.agent_create": "サンドボックスの外で起動するものは引き続き確認します。",
    "crit.kind.still.agent_import": "サンドボックスの外で起動するものは引き続き確認します。",
    "crit.kind.still.report": "公開リポジトリへの報告は引き続き確認します。",
    "crit.kind.locked": "常に確認",
    "crit.why.policy": "何に許可が必要かを決める設定なので、変更できるのはあなただけです。",
    "crit.why.secret": "キーを作成または無効化します。",
    "crit.why.tools": "エージェントに新しいツールや広いアクセスを与えます。",
    "crit.why.address": "すべてのリンク、サインイン、Hub がこのアドレスを使います。",
    "crit.why.publish": "あなたの名前で公開します。",
    "crit.why.machine": "このマシンでサンドボックスの外で動くものを変更します。",
    "crit.why.tests": "テストを実行する場所や、サインインする人を変更します。",
    "crit.why.apps": "アプリがエージェントに送る内容を変更します。",
    "crit.why.other": "この種類は毎回確認します。",
    "ap.dontAsk": "許可して、次からはそのまま実行",
    "ap.every.widens": "エージェントの権限が広がるか、サンドボックスの外に出ます。",
    "ap.every.secrets": "シークレットを読み取るか変更します。",
    "ap.every.deletes": "データを削除します。",
    "ap.every.money": "お金を使います。",
    "ap.askedEvery": "Den はこれを毎回確認します。",
    "ap.dontAsk.failed": "{what}。「次からはそのまま実行」を保存できませんでした: {error}。次回も確認します。",
    "ap.dontAsk.link": "設定 › 既定値 › {kind} で変更する",
    "bell.m.dontAsk": "「{what}」は確認しないようにしました。独自の設定がないすべてのプロジェクトで、そのまま実行します。",
    "crit.kind.follow": "上の設定に従う",
    "crit.kind.set": "この種類に設定されています。",
    "crit.kind.byGroup": "これは「エージェントによる設定変更」の行で決まります。",
    "crit.kind.byGroup.link": "エージェントによる設定変更を開く",
    "ap.dontAsk.covers": "Den は{where}「{kind}」についてもう確認しません。実行のたびにベルの履歴に残ります。",
    "ap.dontAsk.every": "すべてのプロジェクトで",
    "ap.stopWatch": "許可して {item} のウォッチをやめる",
    "ap.stopWatch.coversHead": "ウォッチをやめる:",
    "ap.stopWatch.covers": "今回は許可し、{where}のウォッチ一覧から {item} を外します。",
    "ap.stopWatch.both": "{project} とすべてのプロジェクト",
    "ap.stopWatch.still": "別のルールがまだ確認するため、また表示されることがあります。",
    "ap.stopWatch.done": "{what}。{item} のウォッチをやめました。",
    "ap.stopWatch.failed": "{what}。{item} のウォッチをやめられませんでした: {error}。ウォッチ一覧に残っています。",
    "bell.m.stopWatch": "{item} のウォッチをやめました。",
    "bell.m.stopWatchStill": "{item} のウォッチをやめました。同じ書き込みは別のルールがまだ確認します。",
    "bell.m.stopWatchFailed": "{item} のウォッチをやめられませんでした: {error}。ウォッチ一覧に残っています。",
    "ap.dontAsk.in": "{project} で",
    "ap.why": "確認する理由:",
    "ap.why.agent": "{agent} が確認を求めています。",
    "ap.why.watched": "{item} はウォッチ中です。",
    "ap.why.pinned": "{item} はピン留めされています。",
    "ap.why.project": "{project} は「先に確認する」に設定されています。",
    "ap.why.all": "エージェントの書き込みは「先に確認する」に設定されています。",
    "ap.why.kind": "「{kind}」は「先に確認する」に設定されています。",
    "ap.why.critical": "「{kind}」は重要に指定されています。",
    "ap.why.strict": "厳格なインストールではこの種類を確認します。",
    "ap.why.setting": "この種類の設定変更は「確認する」になっています。",
    "ap.why.change": "変更する",
    "ap.dontAsk.done": "{what}。今後「{kind}」は確認しません（{where}）。実行のたびにベルの履歴に残ります。",
    "crit.why.project_mcp_add": "プロジェクトのエージェントに新しいツールを与えます。",
    "crit.why.project_mcp_update": "エージェントの呼び出し先を別のアドレスに変えます。",
    "crit.why.host_login_agent_install": "ログインのたびに、このマシンのサンドボックス外でスクリプトを実行します。",
    "crit.why.host_login_agent_uninstall": "このマシンのサンドボックス外でスクリプトを実行します。",
    "crit.why.persona_hub_allow": "ほかの人のペルソナに独自のモードとコマンドを与えます。",
    "crit.why.persona_copy_all": "すべてのペルソナの指示を、あなたの名前で Hub に公開します。",
    "crit.why.approval_policy": "何に許可が必要かを決めます。",
    "crit.why.web_url_set": "すべてのリンク、サインイン、Hub がこのアドレスを使います。",
    "crit.why.state_folder_own": "Den を新しい空の状態フォルダーに移して再起動します。",
    "crit.why.hub_connect": "エージェントが公開し読み取る先を変えます。",
    "crit.why.gate_box_set": "テスト用マシンがエージェントのテストを実行できるようになります。",
    "crit.why.gate_runner_token_create": "シークレットを作成します。",
    "crit.why.test_person_setup": "テストがサインインに使う人を作成します。",
    "crit.why.db_rollback_rehearse": "データのコピーに対してプロジェクトのコードを実行します。",
    "crit.why.image_rollback_keep": "古いロールバックイメージを削除することがあります。",
    "crit.why.embed_key_create": "Web アプリがエージェントにメッセージを送り、状態を読めるようになります。",
    "crit.why.embed_key_revoke": "このキーを使う Web アプリが使えなくなります。",
    "ap.why.self_update": "新しいバージョンは「先に確認する」に設定されています。",
    "ap.why.changeKind": "この種類の設定を変える",
    "ap.why.changeSetting": "その設定を変える",
    "ap.why.changeWatch": "ウォッチリストを変更",
    "ap.why.show": "表示する",
    "bell.m.dontAskIn": "「{what}」は確認しないようにしました。{project} で、そのまま実行します。",
    "bell.m.dontAskFailed": "「{what}」の「次からはそのまま実行」を保存できませんでした: {error}。次回も確認します。",
    "crit.k.agent_create": "新しいエージェントを起動",
    "crit.k.agent_mode": "エージェントのモードを変更",
    "crit.k.agent_folder": "エージェントのフォルダーを変更",
    "crit.k.agent_stop": "エージェントを停止",
    "crit.k.agent_restart": "エージェントを再起動",
    "crit.k.agent_sandbox_set": "エージェントのサンドボックスを変更",
    "crit.k.agent_read_allow": "エージェントが読めるファイルを増やす",
    "crit.k.agent_import": "他の場所からエージェントを取り込む",
    "crit.k.persona_create": "ペルソナを作成",
    "crit.k.persona_update": "ペルソナを変更",
    "crit.k.setting_change": "Den の設定を変更",
    "crit.k.approval_policy": "許可が必要なものを変更",
    "crit.k.den_update": "Den を更新",
    "crit.k.den_restart": "Den を再起動",
    "crit.k.host_login_agent_install": "ログインエージェントをインストール",
    "crit.k.host_login_agent_uninstall": "ログインエージェントを削除",
    "crit.k.host_restart": "ターミナルホストを再起動",
    "crit.k.den_pin_commit": "Den をあるバージョンに固定",
    "crit.k.den_sandbox_on": "Den のサンドボックスをオンにする",
    "crit.k.den_env_hold_on": "エージェントに渡す環境変数を止める",
    "crit.k.den_env_allow_keep": "指定した変数をエージェントに残す",
    "crit.k.web_url_set": "Den のウェブアドレスを変更",
    "crit.k.state_folder_own": "Den の状態フォルダーを引き継ぐ",
    "crit.k.hub_connect": "Den を Hub に接続",
    "crit.k.report": "レポートを送信",
    "crit.k.gate_settings_set": "テスト実行の順番の決め方を変更",
    "crit.k.gate_box_set": "テスト機を追加または変更",
    "crit.k.gate_box_remove": "テスト機を削除",
    "crit.k.gate_runner_token_create": "テストランナー用のキーを作成",
    "crit.k.gate_runner_entry_set": "テストランナーの登録を変更",
    "crit.k.test_person_setup": "テスト用インストールのテスト用の人物を設定",
    "crit.k.embed_key_create": "アプリ用のキーを作成",
    "crit.k.embed_key_revoke": "アプリのキーを取り消す",
    "pmode.none": "Den 全体の既定を使う",
    "pmode.following": "Den 全体の既定に従っています: {m}",
    "pmode.setHere": "このプロジェクトで設定: {m} (Den 全体は {dw})",
    "pmode.changeDw": "Den 全体の既定を変更",
    "dwmode.now": "Den 全体で有効: {m}",
    "dwmode.persona": "各ペルソナ独自のモード",
    "dwmode.over": "{n} 件のプロジェクトがこれを上書きしています:",
    "dwmode.overNone": "これを上書きしているプロジェクトはありません。",
    "pmode.agent": "{name}: {m} ({src}から)",
    "pmode.runsAs":
      "{name}: {m} ({src}から)。再起動するまで {running} で動きます。",
    "pmode.stopped": "停止中",
    "pmode.noAgents": "このプロジェクトにはまだエージェントがいません。",
    "pmode.follow": "独自の設定を持つ {n} 体のエージェントにも適用",
    "pmode.followW": "プロジェクトに従うようにしています…",
    "pmode.followS": "プロジェクトに従うようになりました。",
    "pmode.followF": "適用できませんでした。何も変わっていません。",
    "pmode.failed": "このプロジェクトのモードを読み込めませんでした。",
    "pm.wsDefault": "このプロジェクトはエージェントを{m}で開始します。",
    "ov.runtime": "ランタイム: {r}",
    "ov.model": "モデル: {m}",
    "ov.latest": "最新",
    "ov.tools": "カスタムツール",
    "pe.what":
      "ペルソナは保存されたエージェントの設定です。ロール、指示、既定のランタイムとモデル、確認なしで実行できることをまとめたものです。同じロールで名前の違うものを複数持てます。",
    "pe.preset": "ロールのプリセット",
    "pe.extra": "追加で許可するコマンド",
    "pe.extraS": "追加",
    "pe.extraP":
      "コマンドの先頭部分を1行に1つ。パターンや正規表現は使えません。Den が各ランタイム向けに変換します。",
    "pe.allows": "{r} で許可されること",
    "pe.ns": "{r} では未対応",
    "pe.nsMode": "{r} はまだ Den から権限モードを受け取れません",
    "pe.nsModel": "{r} は Den からモデルを受け取りません",
    "pe.nsPat": "パターンではなく単純な先頭部分を使ってください",
    "pe.nsBad": "単純な先頭部分ではありません",
    "pe.badCmd":
      "「{c}」は単純なコマンドの先頭部分ではありません。英字、数字、単一の空白と . _ / : = @ % + , - を使ってください",
    "pe.raw": "ランタイムの設定を直接編集…",
    "pe.rawLater": "ランタイムの設定ファイルを開く機能は今後追加されます。",
    "pe.vendor": "ベンダー固有",
    "pe.instr": "指示",
    "pe.runtime": "既定のランタイム",
    "pe.model": "モデル",
    "pe.ver": "バージョン",
    "pe.packs": "スキルパック",
    "pe.packsList": "ファイルのリスト: {list}",
    "pe.rtDefault": "ランタイムの既定",
    "pe.perms": "権限モード",
    "pe.noneCmd": "なし",
    "pe.loading": "読み込み中…",
    "pe.loadFail": "ペルソナを読み込めませんでした。",
    "pe.src.builtin": "Den に付属",
    "pe.src.distribution": "ディストリビューション",
    "pe.src.local": "自分の",
    "pe.src.hub": "hub",
    "pe.src.project": "プロジェクト",
    "pe.src.builtin.p":
      "以前の Den に付属していました。ここでは読み取り専用です。カスタマイズするには複製してください。",
    "pe.src.distribution.p":
      "ディストリビューションに含まれています。ここでは読み取り専用です。複製してカスタマイズしてください。",
    "pe.src.local.p": "このマシン上のあなたのものです。",
    "pe.noHub": "Den Hub のペルソナはありません。",
    "pe.connectHub": "ペルソナを使うには Hub に接続してください。",
    "pe.noneYet": "ペルソナはまだありません。",
    "pe.src.hub.p": "Den Hub で共有されています。ここでは読み取り専用です。",
    "pe.src.project.p":
      "このプロジェクトのリポジトリ (.den/personas) から。ここでは読み取り専用です。リポジトリで変更してください。",
    "pe.new": "新しいペルソナ",
    "pe.dupT": "ペルソナを複製",
    "pe.edit": "ペルソナを編集",
    "pe.dup": "複製",
    "pe.more": "{n} の操作",
    "pf.create": "ペルソナを作成",
    "pf.delT": "{n} を削除しますか?",
    "pf.delB": "すでに使っているエージェントは今のプロンプトのままです。",
    "pf.g.who": "誰か",
    "pf.g.what": "何をするか",
    "pf.g.how": "どう動くか",
    "pf.g.may": "何をしてよいか",
    "pf.cmdAdd": "コマンドを追加",
    "pf.cmdNone": "ロールの分のみ",
    "pf.cmdsPreset":
      "{role} ロールはすでに次を許可しています: {list}。ここで追加できます。",
    "pf.need.name": "名前を入力してください。",
    "pf.need.role": "ロールを選んでください。",
    "pf.need.instr": "指示を書いてください。",
    "pf.need.desc": "何をするかを1行で書いてください。",
    "pf.packs": "スキルパックを読み込む",
    "pf.roleHelp": "指示・カテゴリ・権限を入力します。あとで変更できます。",
    "pf.roleAsk": "指示・カテゴリ・権限を {role} のものに置き換えますか?",
    "pf.roleReplace": "置き換える",
    "pf.roleKeep": "自分のものを残す",
    "pf.packsOwn":
      "オン: このペルソナ専用のパック ({n}) を使います。オフ: なし。",
    "pf.packsInstall": "オン: インストールのスキルパック。オフ: なし。",
    "pe.editB": "編集",
    "ap.do.persona_hub_allow":
      "Hub のペルソナ {name} (v{version}) に独自のモードとコマンドを使わせる",
    "ap.do.persona_hub_allow.text": "{name} v{version} に新しい指示があります",
    "ap.det.persona_text_allow.added": "「{text}」",
    "ap.det.persona_text_allow.only":
      "変わるのは本文だけです。新しい権限は求めません。",
    "ap.det.persona_text_allow.until":
      "許可するまで、{agents} は v{on} で起動します。",
    "ap.det.persona_text_allow.here": "この Den だけで確認します",
    "pe.hub.what.text": "v{version} の新しい指示",
    "crit.k.persona_hub_allow": "Hub のペルソナのモードとコマンドを許可",
    "ap.det.persona_hub_allow.persona":
      "ペルソナ: {name}、バージョン {version}（Hub）",
    "ap.det.persona_hub_allow.mode": "モード: {mode}",
    "ap.det.persona_hub_allow.commands":
      "確認なしで実行するコマンド: {commands}",
    "ap.det.persona_hub_allow.runtime":
      "Den がモードを適用できないランタイム: {runtime}",
    "ap.det.persona_hub_allow.then":
      "このバージョンのエージェントは次の起動か再起動で適用されます。新しいバージョンは再び確認します。",
    "pe.whatHub":
      "エージェントが従う指示です。Hub のペルソナは会社のものです。編集は Hub で行います。",
    "pe.copyAll": "すべて Hub にコピー",
    "pe.copyAll.ok": "{count} 件を Hub にコピー",
    "pe.copyAll.nothing": "すべてのペルソナはすでに Hub にあります。",
    "pe.copyAll.done.one": "1 件のペルソナを Hub にコピーしました。",
    "pe.copyAll.done.n": "{count} 件のペルソナを Hub にコピーしました。",
    "pe.copyAll.see": "Hub で見る ↗",
    "pe.copyAll.partTitle": "{total} 件中 {done} 件を Hub にコピーしました",
    "pe.copyAll.copied": "{name}: コピーしました。",
    "pe.copyAll.seeOne": "Hub で見る ↗",
    "pe.copyAll.failed": "{name}: コピーできませんでした。{why}",
    "pe.copyAll.why.hub_unreachable": "Hub から応答がありません。",
    "pe.copyAll.why.persona_changed": "一覧を表示した後に内容が変わりました。",
    "pe.copyAll.why.persona_gone": "この Den にはもうありません。",
    "ap.do.persona_copy_all": "{count} 件のペルソナを Hub にコピー",
    "crit.k.persona_copy_all": "すべてのペルソナを Hub にコピー",
    "ap.det.persona_copy_all.copy": "{name}: コピーします",
    "ap.det.persona_copy_all.skip_match":
      "{name}: すでに Hub にあるため変更しません",
    "ap.det.persona_copy_all.rename":
      "{name}: Hub に別の内容があるため {to} としてコピー",
    "ap.det.persona_copy_all.hub": "コピー先の Hub: {hub}",
    "ap.det.persona_copy_all.then":
      "Hub のコピーはあなただけが見られます。Hub の内容は上書きしません。",
    "pe.f.label": "表示",
    "pe.f.all": "すべて",
    "pe.f.hub": "Hub から",
    "pe.f.den": "この Den",
    "pe.den": "この Den",
    "pe.den.only": "この Den だけにあります。",
    "pe.agents.none": "エージェントなし",
    "pe.agents.one": "エージェント 1 件",
    "pe.agents.n": "エージェント {n} 件",
    "pe.hub.from": "Hub から",
    "pe.hub.fromAt": "Hub から · {company}",
    "pe.hub.unlinked":
      "この Den を会社の Hub に接続すると、そこで共有されているペルソナを使えます。",
    "pe.hub.link": "Hub に接続",
    "pe.hub.readAt": "{ago}に読み込み",
    "pe.hub.readNow": "今すぐ読み込む",
    "pe.hub.never": "まだ読み込んでいません。",
    "pe.hub.tryAgain": "再試行",
    "pe.hub.unreachable":
      "Hub に接続できません。{ago}のコピーを表示しています。エージェントは引き続き使えます。",
    "pe.hub.unreachableNever":
      "Hub に接続できず、まだ何も読み込んでいません。接続を確認して再試行してください。",
    "pe.hub.rejected":
      "Hub がこの Den を受け付けません。設定の Hub で再接続してください。",
    "pe.hub.noSupport":
      "この Hub はまだこの Den にペルソナを提供していません。",
    "pe.hub.empty": "まだ誰もペルソナを共有していません。",
    "pe.hub.new": "Hub で新規ペルソナ",
    "pe.hub.open": "Hub で開く",
    "set.agents.hub_skill_waits": "待機中のスキルのバージョン",
    "set.agents.hub_skill_waits.d":
      "あなたの許可、または Hub での承認を待っている Hub のスキルのバージョンです。",
    "set.hsw.on": "v{m} を使用中",
    "set.hsw.waitOn.allow":
      "バージョン {n} はあなたの許可を待っています。それまでエージェントはバージョン {m} を使います。",
    "set.hsw.wait.allow": "バージョン {n} はあなたの許可を待っています。",
    "set.hsw.waitOn.hub":
      "バージョン {n} は、オーナーまたは管理者が Hub でコードを承認するのを待っています。それまでエージェントはバージョン {m} を使います。",
    "set.hsw.wait.hub":
      "バージョン {n} は、オーナーまたは管理者が Hub でコードを承認するのを待っています。",
    "set.hsw.waitOn.uncovered":
      "バージョン {n} は使えません。Hub の承認に {file} が含まれていません。Hub で新しいバージョンが必要です。エージェントはバージョン {m} を使い続けます。",
    "set.hsw.wait.uncovered":
      "バージョン {n} は使えません。Hub の承認に {file} が含まれていません。Hub で新しいバージョンが必要です。",
    "set.hsw.waitOn.unreadable":
      "バージョン {n} は使えません。__DEN_TITLE__ がファイルを読み取れません。エージェントはバージョン {m} を使い続けます。",
    "set.hsw.wait.unreadable":
      "バージョン {n} は使えません。__DEN_TITLE__ がファイルを読み取れません。",
    "set.hsw.text": "テキストのみ。",
    "set.hsw.approved":
      "コードを追加します。Hub でオーナーまたは管理者が承認済みです。",
    "set.hsw.code": "コードを追加します。",
    "set.hsw.changed": "変更: {files}",
    "set.hsw.added": "追加: {files}",
    "set.hsw.more": "ほか {k} 件",
    "set.hsw.allow": "許可…",
    "set.hsw.open": "Hub で開く",
    "set.hsw.approve": "Hub で承認",
    "set.hsw.empty":
      "待っているものはありません。エージェントは各スキルの承認済みの最新バージョンを使います。",
    "set.hsw.loading": "読み込み中…",
    "set.hsw.unreachable":
      "Hub に接続できなかったため、この一覧は古い可能性があります。エージェントは現在のバージョンを使い続けます。",
    "set.hsw.retry": "再試行",
    "set.hsw.allowed":
      "{name} v{n} を許可しました。エージェントは次の起動で取り込みます。",
    "ap.do.hub_skill_allow": "{name} v{version} はコードを追加します",
    "ap.do.hub_skill_allow.text":
      "{name} v{version} に新しいテキストがあります",
    "crit.k.hub_skill_allow": "Hub のスキルの新しいバージョンを許可",
    "ap.det.hub_skill_allow.changed": "変更: {files}",
    "ap.det.hub_skill_allow.added": "追加: {files}",
    "ap.det.hub_skill_allow.changes": "Hub で変更を見る ↗",
    "ap.det.hub_skill_allow.code":
      "このコードはオーナーまたは管理者が Hub で承認しました。エージェントはスキルを使うときに実行できます。",
    "ap.det.hub_skill_allow.text":
      "変わるのはテキストだけです。コードは含まず、新しい権限も求めません。",
    "ap.det.hub_skill_allow.until":
      "許可するまでエージェントは v{on} を使います。許可すると、各エージェントは次の起動で v{version} を取り込みます。",
    "ap.det.hub_skill_allow.then":
      "許可すると、各エージェントは次の起動で v{version} を取り込みます。",
    "ap.det.hub_skill_allow.here": "この Den だけで確認しています。",
    "pe.hub.onlyYou": "自分のみ",
    "pe.hub.team": "選んだ人",
    "pe.hub.everyone": "全員",
    "pe.hub.everyoneAt": "{company} の全員",
    "pe.hub.by": "作成: {who}",
    "pe.hub.byYou": "作成: 自分",
    "pe.hub.allow": "許可…",
    "pe.hub.waits": "許可待ち: {what}",
    "pe.hub.allowed": "許可済み: {what}",
    "pe.copy.ok": "Hub にコピー",
    "pe.copy.title": "{n} を Hub にコピーしますか?",
    "pe.copy.body":
      "名前、説明、役割、指示が Hub に送られ、あなただけが見られるペルソナになります。共有は Hub で行います。モードとコマンドはここに残ります。",
    "pe.copy.done":
      "{n} を Hub にコピーしました。Hub で共有するまで、あなただけが見られます。",
    "pe.copy.persona_exists":
      "同じ名前のペルソナが Hub にあります。Hub で編集するか、別の名前で複製してください。",
    "pe.copy.persona_forbidden":
      "Hub であなたはペルソナを追加できません。会社の Hub 管理者に依頼してください。",
    "pe.copy.persona_invalid":
      "Hub がペルソナの {field} を拒否しました。短くするか変更して、もう一度コピーしてください。",
    "pe.copy.hub_unlinked":
      "この Den は Hub に接続されていません。設定の Hub で接続してください。",
    "pe.copy.hub_rejected":
      "Hub がこの Den を受け付けません。設定の Hub で再接続してください。",
    "pe.copy.hub_no_personas":
      "この Hub はまだペルソナを受け付けません。Hub の更新後に再試行してください。",
    "pe.copy.hub_unreachable":
      "Hub に接続できず、コピーされませんでした。再試行してください。",
    "pe.view": "表示",
    "pe.save": "ペルソナを保存",
    "pe.del": "削除",
    "pe.deleted": "{n} を削除しました",
    "pe.name": "名前",
    "pe.nameP": "例: Rita",
    "pe.role": "ロール",
    "pe.roleHelp":
      "ロールはこのペルソナの初期テンプレートを決め、Den が作業を割り当てられるようにします。指示に隠れた内容は追加しません。",
    "pe.desc": "1行の説明",
    "pe.cat": "カテゴリー",
    "pe.copy": "{n}（コピー）",
    "pe.ro": "ここでは読み取り専用です。複製すると自分用のコピーを作れます。",
    "pf.search": "名前、ロール、説明でペルソナを検索",
    "pf.cat": "カテゴリー",
    "pf.src": "提供元",
    "pf.all": "すべて",
    "pf.none":
      "一致するペルソナはありません。フィルターを解除するか、新しく作成してください。",
    "pf.clear": "フィルターを解除",
    "cat.engineering": "エンジニアリング",
    "cat.design": "デザイン",
    "cat.product": "プロダクト",
    "cat.marketing": "マーケティング",
    "cat.operations": "オペレーション",
    "rt.installed": "インストール済み",
    "rt.missing": "未インストール",
    "rt.notInst": "{r} は未インストール",
    "rt.later": "今後",
    "rt.fallback":
      "{p} の既定のランタイム {r} はここにインストールされていないため、{f} で開始します。",
    "ver.latest": "最新",
    "ver.latestP": "最新（新しいリリースに追従）",
    "ver.newer": "新しい版あり",
    "ver.newerP":
      "このモデルの新しいバージョンがあります。変更するまでこのバージョンに固定されます。",
    "ver.newerOf": "新しい版: {v}",
    "ver.use": "最新を使う",
    "ver.pinned": "{v} に固定",
    "ver.usedLatest": "{n} は最新バージョンに追従します",
    "set.agents.personas": "ペルソナ",
    "set.agents.rotation": "交代",
    "set.agents.hub": "Hub",
    "n.agents": "エージェント",
    "n.denAgent": "__DEN_TITLE__ エージェント",
    "n.coach": "Coach",
    "n.terminal": "ターミナル",
    "n.terminalTip":
      "ターミナルの一覧。それぞれプロジェクトのフォルダーで開きます",
    "ag.term.started": "{w} でターミナルを開きました",
    "ag.term.failed": "Den はターミナルを開けませんでした: {e}",
    "ag.start.lastLines": "停止する前に表示した内容:",
    "ag.term.ptyFailed":
      "Den はターミナルを開けませんでした: このマシンが PTY を割り当てませんでした ({e})。不要なターミナルを閉じるか、doctor を実行してください。",
    "ag.term.noWs": "有効なプロジェクトがありません。先に有効にしてください。",
    "ws.termHere": "新しいターミナル",
    "ws.termHereTip":
      "このプロジェクトのフォルダーで新しいターミナルを Den 内に開く",
    "tm.count": "ターミナル {n}",
    "tm.count1": "ターミナル {n}",
    "tm.running": "実行中 ({n})",
    "tm.exited": "終了 ({n})",
    "tm.lastUsed": "最終使用 {when}",
    "tm.restart": "再起動",
    "tm.restartName": "{id} を同じフォルダーで再起動",
    "tm.none": "まだターミナルはありません",
    "tm.noneP": "「新しいターミナル」を押すと {scope} で開きます。",
    "tm.empty":
      "左のターミナルを選ぶと開きます。複数開くと並べて表示します（最大 4）。",
    "tm.pick": "新しいターミナルを開くプロジェクト…",
    "tm.moved":
      "{n} 個のターミナルを「ターミナル」に移しました。閉じたものはありません。",
    "tm.moved1":
      "{n} 個のターミナルを「ターミナル」に移しました。閉じたものはありません。",
    "tm.openList": "ターミナルを開く",
    "tm.dismiss": "閉じる",
    "kind.agent": "エージェント",
    "kind.terminal": "ターミナル",
    "ag.sub.agents": "エージェント {n}",
    "ag.sub.agent": "エージェント {n}",
    "ag.sub.shells": "シェル {n}",
    "ag.sub.shell": "シェル {n}",
    "ag.sub.noneInProjects": "プロジェクトのエージェント 0",
    "ag.all": "すべてのプロジェクト",
    "ag.waiting": "対応待ち",
    "ag.waiting.approval": "許可待ち",
    "ag.waiting.permission": "権限の確認待ち",
    "ag.waiting.input": "入力待ち",
    "ag.waiting.asked": "質問があります",
    "ag.waiting.trust": "待機中: このフォルダを信頼しますか?",
    "ag.waiting.account": "待機中: 別のログインの会話",
    "ag.band.needs": "対応が必要",
    "ag.band.done": "完了・未確認",
    "ag.band.working": "作業中",
    "ag.band.idle": "待機中",
    "ag.band.thisDen": "この Den",
    "ag.thisDen.coach": "Coach: 実行する価値のある提案 {n} 件 ›",
    "ag.thisDen.neverState": "一度も起動していません",
    "ag.thisDen.offState": "停止中",
    "ag.thisDen.what":
      "この __DEN_TITLE__ についての質問に答え、許可した変更を行います。",
    "ag.thisDen.start": "開始",
    "ag.thisDen.startW": "{name} を開始しています…",
    "ag.thisDen.startS": "{name} を開始しました",
    "ag.thisDen.startF": "{name} を開始できませんでした",
    "sa.never":
      "{name} はまだ起動していません。Coach は起動しなくても動きます。",
    "ag.chip.needs": "対応が必要",
    "ag.chip.needsWhy": "対応が必要 · {why}",
    "ag.chip.done": "完了",
    "ag.chip.working": "作業中",
    "ag.chip.idle": "待機中",
    "ag.why.permission": "許可",
    "ag.why.asked": "質問",
    "ag.why.approval": "承認",
    "ag.why.trust": "フォルダの信頼",
    "ag.why.account": "別のログイン",
    "ag.whyLong.permission": "許可を求めています",
    "ag.whyLong.asked": "質問しています",
    "ag.whyLong.approval": "承認を待っています",
    "ag.whyLong.trust": "フォルダの信頼を求めています",
    "ag.whyLong.account": "使うログインの選択を求めています",
    "ag.tag.server": "サーバー", // words-ok: the approved mock's "Server" tag
    "ag.sub.needs": "対応が必要 {n}",
    "ag.sub.needsOne": "対応が必要 {n}",
    "ag.sub.done": "完了・未確認 {n}",
    "ag.sub.doneOne": "完了・未確認 {n}",
    "ag.sub.working": "作業中 {n}",
    "ag.sub.idle": "待機中 {n}",
    "ag.sub.idleOne": "待機中 {n}",
    "ag.meta.finished": "{ago}に完了",
    "ag.whyLong.command": "コマンドの実行を求めています",
    "ag.whyLong.tool": "{tool} の使用を求めています",
    "ag.meta.seen": "たった今確認",
    "ag.list.failed": "一覧を読み込めませんでした。",
    "ag.list.retry": "再試行",
    "ag.list.keepRunning": "エージェントは動き続けています。",
    "ag.list.loading": "エージェントを読み込み中",
    "bell.doneRow": "{name} が完了",
    "bell.seenSub": "{where} · 確認済み",
    "bell.title": "通知",
    "bell.n": "通知: 未読 {n} 件",
    "bell.markAll": "すべて既読にする",
    "bell.empty": "今、対応が必要なものはありません。",
    "bell.notShown": "表示していない種類: {kinds}。",
    "bell.sep": "、",
    "bell.settings": "通知の設定",
    "bell.older": "{d}日より古い通知({n})",
    "bell.updates": "お知らせ({n})",
    "bell.rep": "同様の通知があと {n} 件",
    "bell.stop": "この種類を表示しない",
    "bell.openInAgents": "エージェントで開く",
    "peek.openInLayout": "レイアウトで開く",
    "peek.close": "閉じる (Esc)",
    "peek.back": "通知に戻る",
    "peek.chipNeed": "対応が必要 · {why}",
    "peek.chipNeedPlain": "対応が必要",
    "peek.chipDone": "完了",
    "peek.chipStopped": "停止済み",
    "peek.chipRunning": "実行中",
    "peek.connecting": "{name} に接続中…",
    "peek.noConnect": "{name} のターミナルに接続できませんでした。",
    "peek.noOpen": "{name} のターミナルを開くことはできません。",
    "peek.noOpenWhy": "{name} のターミナルを開くことはできません: {why}",
    "peek.retry": "再試行",
    "peek.finished":
      "{name} は見ている間に完了しました。今はあなたにとってアイドルです。",
    "peek.stopped": "{name} は停止しました。答えることはありません。",
    "peek.restart": "再起動",
    "peek.next": "{name} ({project}) もあなたを必要としています: {why}",
    "peek.whyWaiting": "あなたを待っています",
    "peek.switch": "{name} に切り替える",
    "peek.footType": "Esc で閉じる · 入力は {name} に送られます",
    "peek.footEsc": "Esc で閉じる",
    "bell.askT": "「{kind}」を表示しませんか?",
    "bell.askB":
      "この種類だけです。アクティビティ記録には残ります。設定でいつでもオンに戻せます。",
    "bell.askYes": "表示しない",
    "bell.cancel": "キャンセル",
    "bell.resume": "再開",
    "bell.m.workerEnded":
      "{name} を終了しました：プルリクエストがマージまたはクローズされました（{prs}）",
    "busy.agResW": "{id} を再開しています…",
    "busy.agResS": "完了：{id} を再開しました。",
    "busy.agResF": "{id} を再開できませんでした。",
    "ag.why.prDone":
      "終了：プルリクエストがマージまたはクローズされました（{prs}）",
    "bell.screen": "画面",
    "bell.undo": "元に戻す",
    "bell.undoMsg": "「{kind}」を表示しなくなりました。",
    "bell.clearRead": "既読を消去",
    "bell.read": "既読にする",
    "bell.server": "__DEN_TITLE__ エージェント",
    "bell.hub": "Hub · {project}",
    "bell.hubAll": "Hub",
    "bell.m.permission": "{name} があなたの許可を待っています",
    "bell.m.permissionWhat": "{name} があなたの許可を待っています: {what}",
    "bell.m.input": "{name} があなたを待っています",
    "bell.m.asked": "{name} からの質問: {text}",
    "bell.m.toLead": "{name} からリード {lead} への質問: {text}",
    "bell.m.settled":
      "{name} が質問を取り下げました。解決済み: {reason}（{text}）",
    "bell.m.settledYou":
      "{name} の質問を取り下げました。解決済み: {reason}（{text}）",
    "bell.m.settledLate":
      "{name} の質問は解決済みでした: {reason}。あなたの回答はその後に届き、エージェントに渡しました（{text}）",
    "bell.m.hubSwitchWaits":
      "Hub の切り替えを終えるには {to} にサインインしてください。それまで __DEN_TITLE__ は {from} のままです",
    "bell.m.hubSwitchExpired":
      "{to} への切り替えはサインインを {days} 日待ったため終了しました。__DEN_TITLE__ は {from} のままです。切り替えるにはもう一度依頼してください",
    "bell.m.hubSwitchFailed":
      "__DEN_TITLE__ は {to} に切り替えられませんでした: {why}。{from} のままです。設定 › Hub でもう一度サインインしてください",
    "ap.hubSwitchSignin": "{url} のサインインを開いています…",
    "bell.m.pick": "{n} 件のプロジェクトで選択が必要です",
    "bell.m.hubMoved":
      "プロジェクト {project} は {hub} に移動しました。リンクを保つには、このインストールをその Hub に切り替えてください。",
    "bell.m.hubFollowed": "Hub は {url} に移転しました",
    "bell.m.hubFollowBadAddress":
      "Hub が示した新しいアドレスは単純な https アドレスではありません（{url}）。Den は以前のアドレスを使い続けます。",
    "bell.m.hubFollowNoChallenge":
      "Hub は新しいアドレスを確認するための証明を返しませんでした（{url}）。Den は以前のアドレスを使い続けます。",
    "bell.m.hubFollowUnproven":
      "新しいアドレスは同じ Hub であることを証明できませんでした（{url}）。Den は以前のアドレスを使い続けます。",
    "bell.m.hubFollowMovedBack":
      "Hub が過去 24 時間以内に離れたアドレスを示しました（{url}）。Den は以前のアドレスを使い続けます。",
    "bell.m.hubFollowNotSaved":
      "Den は Hub の新しいアドレスを保存できませんでした（{url}）。Den は以前のアドレスを使い続けます。",
    "bell.pickBody":
      "Den はどの Hub プロジェクトが合うか判断できません。クリックして選んでください。それまで何も保存されません。",
    "bell.m.hostRestarted":
      "__DEN_TITLE__ はターミナルホストをインストール済みのバージョンで再起動しました。新しいエージェントとターミナルが再び起動できます。再開したエージェント: {names}。終了したターミナル: {terminals} 件。",
    "bell.m.hostRestartedAgents":
      "__DEN_TITLE__ はターミナルホストをインストール済みのバージョンで再起動しました。新しいエージェントとターミナルが再び起動できます。再開したエージェント: {names}。実行中のターミナルはありませんでした。",
    "bell.m.hostRestartedTerminals":
      "__DEN_TITLE__ はターミナルホストをインストール済みのバージョンで再起動しました。新しいエージェントとターミナルが再び起動できます。実行中のエージェントはありませんでした。終了したターミナル: {terminals} 件。",
    "bell.m.hostRestartedNone":
      "__DEN_TITLE__ はターミナルホストをインストール済みのバージョンで再起動しました。新しいエージェントとターミナルが再び起動できます。実行中のエージェントもターミナルもありませんでした。",
    "bell.m.hostRestartedCut":
      "__DEN_TITLE__ はターミナルホストをインストール済みのバージョンで再起動しました。新しいエージェントとターミナルが再び起動できます。再開したエージェント: {names}。終了したターミナル: {terminals} 件。作業の途中で中断され、最後の手順を確認して続けるよう伝えたエージェント: {cut}。",
    "bell.m.hostRestartedAgentsCut":
      "__DEN_TITLE__ はターミナルホストをインストール済みのバージョンで再起動しました。新しいエージェントとターミナルが再び起動できます。再開したエージェント: {names}。実行中のターミナルはありませんでした。作業の途中で中断され、最後の手順を確認して続けるよう伝えたエージェント: {cut}。",
    "bell.m.rsTimedOut":
      "{id} は再起動されませんでした: {min} 分後も作業中でした",
    "bell.m.rsJob":
      "{id} は再起動されませんでした: バックグラウンドのジョブが実行中です ({cmd}、{min} 分)",
    "bell.m.rsFailed": "{id} は再起動されませんでした",
    "bell.m.rsUnknown":
      "{id} は再起動されませんでした: Den はターンの終了を判定できません",
    "bell.m.agentsRefreshedAsking":
      "Den {v} のツールのために再起動: {ids}。回答が必要: {waiting}",
    "bell.m.agentsRefreshed":
      "Den {v} のツールを読み込むため再起動しました: {ids}",
    "bell.m.noHub": "{n} 件のエージェントが Hub なしで起動しました",
    "bell.m.restartFailed": "{name} は再起動後に戻りませんでした: {why}",
    "bell.m.handoffRelaunched":
      "{name} は引き継ぎを保存し、Den が再起動しました。",
    "bell.m.contextStartOver":
      "{name} は開始時点で {tokens} トークンあり、上限の {limit} を超えているため、さらに 50,000 増えるまで交代しません。避けるには、コンテキストの上限サイズを上げてください。",
    "bell.m.relaunchHeld":
      "{name} はまた交代の時期ですが、{minutes} 分以内に再起動したばかりなので待ちます。",
    "bell.m.turnWaitExpired":
      "{name} の待ちは期限切れです: {minutes} 分以内にターンの終わりを確認できませんでした。もう一度頼むか、今すぐ割り込んで実行してください。",
    "bell.m.unaskedExit":
      "{name} は Den が求めていないのに終了しました (終了コード {code}): {why}",
    "bell.m.trust": "{name}: 待機中: このフォルダを信頼しますか?",
    "set.agents.account_pairs": "エージェントが続行してよいログイン",
    "set.agents.account_pairs.d":
      "このコンピュータのログインが別のログインに移ると、最初のログインで会話を始めたエージェントは停止して待ちます。Den が確認した組み合わせごとに、待っている各エージェントを同じ会話で再起動して続行させてよいかを選びます。ログインの質問に Den が代わりに答えることはありません。再起動するのはログインの通知を表示していて作業中でないエージェントだけで、ログインの移行ごとに最大 1 回です。組み合わせは Den が初めて確認した後にここに表示されます。",
    "set.agents.account_pairs.none": "まだ組み合わせはありません。",
    "set.agents.account_pairs.login": "ログイン {n}",
    "set.agents.account_pairs.o.allow": "許可",
    "set.agents.account_pairs.o.ask": "毎回確認",
    "set.agents.account_pairs.o.deny": "許可しない",
    "bell.m.accountPair":
      "{n} 件のエージェントが停止中です。会話はログイン {from} で始まり、このコンピュータは現在ログイン {to} です。",
    "bell.m.accountStill":
      "{n} 件のエージェントは Den が再起動した後も停止中です。",
    "bell.accountPairBody":
      "許可: Den は待っている各エージェントを同じ会話で再起動し、続行するよう伝えます。ログインの質問に Den が代わりに答えることはありません。再起動するのはログインの通知を表示していて作業中でないエージェントだけで、ログインの移行ごとに最大 1 回です。許可しない場合は停止したままになります。後で設定で変更できます。",
    "bell.accountStillBody":
      "再起動しても解除されませんでした。このログインの移行では、Den はもう再起動しません。エージェントでログインの質問に答えてください。",
    "bell.accountPairSettings": "設定 › エージェント",
    "bell.m.accountWaiting": "{n}件のエージェントが別ログインの会話で停止中",
    "bell.m.trustDeclined":
      "{name}: 開始しませんでした: このフォルダは信頼されていません。再開して Yes を選んでください。",
    "bell.m.policyRan": "代わりに実行しました: {what}（{name}）",
    "bell.m.policyFailed": "代わりに実行しましたが失敗しました: {what}（{name}）。{error}",
    "bell.m.heldAllow": "{name} があなたの許可を待っています: {what}",
    "bell.m.heldWithdrawn":
      "{name} が依頼を取り下げました: {what}。理由: {reason}",
    "bell.m.personaUnapproved":
      "{name} には現在、会社で承認されたバージョンがありません。使用中のエージェントは今のバージョンのままになります。",
    "bell.m.personaGone":
      "{name} は Den Hub にもこのマシンにもありません。使っているエージェントは、持っているテキストのまま動き続けます。",
    "bell.m.trainStopped":
      "リリーストレインは {step} で停止しました（{code}）。",
    "bell.m.trainStoppedAgent":
      "{name}: リリーストレインは {step} で停止しました（{code}）。",
    "bell.m.quarantineExpiringAgent":
      "{name}: 不安定として隔離したテストが {expires} に期限切れになります: {file}",
    "bell.m.quarantineExpiring":
      "不安定として隔離したテストが {expires} に期限切れになります: {file}",
    "bell.m.gateLapsed":
      "{name} の {kind} ゲート枠「{label}」が失効しました: 更新されず、見積もりを過ぎました。次の実行が始まりました。",
    "bell.m.vschedPass": "{env} の予定実行: {n} 件のチェックが通りました。",
    "bell.m.vschedFail":
      "{env} の予定実行: {total} 件中 {n} 件のチェックが失敗しました。",
    "bell.m.vschedExpire":
      "スケジュール「{name}」の許可はあと {n} 日で切れます。",
    "bell.m.heldAllowAsk": "あなたの許可を待っています: {what}",
    "bell.m.heldAllowClaimed":
      "あなたの許可を待っています: {what}。あなたが {name} として依頼しました（未確認）。",
    "bell.m.shared": "{actor} さんが {title} を共有しました",
    "bell.m.sharedNote": "{actor} さんが {title} を共有しました: {note}",
    "bell.m.sharedAgent": "エージェント {actor} が {title} を共有しました",
    "bell.m.sharedAgentNote":
      "エージェント {actor} が {title} を共有しました: {note}",
    "bell.m.heldLapsed":
      "{name} の依頼は応答がないまま期限切れになりました: {what}。何も実行していません。エージェントにもう一度依頼するよう伝えました。",
    "bell.m.heldLapsedAsk":
      "依頼が応答のないまま期限切れになりました: {what}。何も実行していません。",
    "bell.m.heldLost":
      "{name} の依頼は再起動で失われました: {what}。この依頼からは何も実行していません。エージェントにもう一度依頼するよう伝えました。",
    "bell.m.heldLostAsk":
      "依頼が再起動で失われました: {what}。この依頼からは何も実行していません。",
    "bell.m.stuckPr":
      "PR {id} は OK で緑ですが、{minutes} 分マージされていません。担当: {owner}。貼り付け: {line}。代理: {backup}。代理が引き継ぎますか？",
    "bell.m.stuckTag":
      "dev タグ {id} は {minutes} 分間ベッドの判定がありません。担当: {owner}。貼り付け: {line}。代理: {backup}。代理が引き継ぎますか？",
    "bell.m.stuckBed":
      "ベッド PASS {id} は {minutes} 分間プロモートされていません。担当: {owner}。貼り付け: {line}。代理: {backup}。代理が引き継ぎますか？",
    "bell.m.stuckRefused":
      "リリース {id} は {minutes} 分前に {step} で拒否されました（{code}）。担当: {owner}。リンク: {line}。代理: {backup}。代理が引き継ぎますか？",
    "bell.m.stuckPromote":
      "プロモート {id} は {minutes} 分間 npm バージョンがありません。担当: {owner}。貼り付け: {line}。代理: {backup}。代理が引き継ぎますか？",
    "bell.m.stuckWaiting":
      "{owner} はリリース手順 {id} を持ったまま {minutes} 分あなたを待っています。開く: {line}。代理: {backup}。代理が引き継ぎますか？",
    "bell.coach.title": "コーチ：やる価値のあることが {count} 件",
    "bell.coach.biggest": "いちばん大きいもの：{what}。",
    "bell.coach.open": "コーチを開く",
    "bell.coach.today": "今日 {time}",
    "bell.m.coachWorth":
      "Coach が、やる価値のあることを {count} 件見つけました。最も大きいのは {agent} です。",
    "bell.m.stuckDialog": "{name} は停止中で、回答が必要です: {line}",
    "bell.m.stuckDialogs": "{n} 件のエージェントがあなたを待っています",
    "bell.m.capHeld":
      "{name} は起動しませんでした: {limit} のうち {n} のエージェントが動いています（{key}）。1 つ止めるか、{key} を上げてください。",
    "bell.m.managedFiles":
      "{repo} には Den の管理ワークフローファイルがないか、古いコピーです。Den がプルリクエストを開きます。",
    "bell.m.staleFix":
      "{repo}: マージ済みのプルリクエストが指す issue {issue} がまだ開いています。",
    "bell.m.restartsWaiting":
      "{n} 件のエージェントが再起動を待っています（数件ずつ再起動します）",
    "bell.m.heldLostAll":
      "あなたの許可を待っていた依頼を再起動後に読み戻せませんでした。失われています。もう一度依頼したエージェントはここに表示されます。",
    "bell.go.h": "見込みを過ぎたテスト枠",
    "bell.go.row": "{who} が {kind} のテスト枠を使用中: {label}",
    "bell.go.sub": "{time} から · 見込み {est} 分 · {over} 分超過",
    "bell.go.subUsual":
      "{time} から · 見込み {est} 分、通常 {usual} 分 · {over} 分超過",
    "bell.go.end": "終了",
    "bell.go.ended": "テスト枠を終了しました。次の順番が始まります。",
    "bell.ap.h": "あなたの許可待ち",
    "bell.ap.row": "{name} の依頼: {what}",
    "bell.ap.rowAsk": "依頼: {what}",
    "bell.ap.rowClaimed": "あなたが {name} として依頼（未確認）: {what}",
    "bell.ap.waits": "{ago} 待機中 · 期限 {time}",
    "bell.ap.allow": "許可",
    "bell.ap.deny": "拒否",
    "bell.ap.done": "許可しました: {what}",
    "rs.now": "{id}: 同じ会話のまま今すぐ再起動しています。",
    "rs.turn": "{id}: ターンが終わったら同じ会話のまま再起動します。",
    "rs.job": "{id}: 待機中: バックグラウンドのジョブ ({cmd}、{min} 分)。",
    "rs.unknown":
      "{id}: ターンがいつ終わるか Den にはわからないため、まだ再起動していません。",
    "rs.nowJob": "今すぐ再起動 (ジョブは終了します)",
    "rs.nowBtn": "今すぐ再起動",
    "rs.all": "{n} 件すべてを今すぐ再起動",
    "rs.none": "再起動が必要なエージェントはありません。",
    "rs.bar": "{n} 件のエージェントは再起動が必要です。",
    "rs.barBtn": "{n} 件すべてを次の待機時に再起動",
    "rs.barBusy": "{total} 件中 {done} 件を再起動中…",
    "rs.barJob": "{total} 件中 {done} 件を再起動中 ({n} 件はジョブを待機中)…",
    "rs.load":
      "Den はこのコンピューターの負荷が下がるのを待っています。再起動待ち: {n} 件。",
    "rs.idle": "{id}: 再起動の順番を待っています。同じ会話のまま再起動します。",
    "rs.allName": "エージェント",
    "rs.done": "{id}: 同じ会話のまま再起動しました。",
    "rs.timedOut":
      "{id}: 再起動されませんでした。{min} 分後も作業中でした。今すぐ再起動するとターンが終わります。",
    "rs.failed":
      "{id}: 再起動できませんでした。エージェントのページから再起動してください。",
    "bell.ap.denied": "拒否しました: {what}",
    "bell.ap.failed": "うまくいきませんでした: {error}",
    "bell.m.ranAway":
      "__DEN_TITLE__ が止まっていた間に {kept} 件が動き続け、{back} 件が戻りました: {names}",
    "bell.m.ranLoggedOut":
      "ログアウトしていた間（{min} 分）に動いたエージェント: {names}",
    "bell.m.stoppedLoggedOut":
      "ログアウトしていた間（{min} 分）に止まったエージェント: {names}",
    "bell.m.keepOffer": "ログアウト後もエージェントを動かす: 適用",
    "bell.m.compacting": "{name} が圧縮を繰り返しています: {m} 分間に {n} 回",
    "bell.m.deliveryFileBad":
      "保留中の配信 {n} 件を読めませんでした。ファイルは {moved} として保存しました。",
    "bell.m.deliveryFileBadUncounted":
      "{file} を読めず、保留中の配信の数もわかりませんでした。ファイルは {moved} として保存しました。",
    "bell.m.deliveryFileBadKept":
      "Den は {file} を読めず、移すこともできませんでした。保留中だった内容なしで配信を続けます。",
    "bell.m.deliveryGone.agent_removed":
      "{name} に配信できませんでした: エージェントは削除されました。件数: {n}",
    "bell.m.deliveryGone.cannot_resume":
      "{name}に配信できませんでした: このマシンで{runtime}が見つからないため、再開できません。未配信のメッセージ: {n}。{runtime}をインストールするか、設定 › ランタイムで場所を指定してから、{name}を再開して送り直してください。",
    "bell.m.deliveryGone.cannot_resume_unknown":
      "{name}に配信できませんでした: このマシンでランタイムが見つからないため、再開できません。未配信のメッセージ: {n}。ランタイムをインストールするか、設定 › ランタイムで場所を指定してから、{name}を再開して送り直してください。",
    "bell.m.deliveryGone.no_agent":
      "{name} に配信できませんでした: この Den にそのエージェントはありません。件数: {n}",
    "bell.m.notAtPrompt":
      "{name}: {n} 件のメッセージが {m} 分待っています。待機中: エージェントが入力プロンプトにいません",
    "bell.m.held.busy":
      "{name}: {n} 件のメッセージが {m} 分待っています。待機中: エージェントはターンの途中です",
    "bell.m.held.trust":
      "{name}: {n} 件のメッセージが {m} 分待っています。待機中: フォルダーを信頼するかの質問が画面に出ています",
    "bell.m.held.permission":
      "{name}: {n} 件のメッセージが {m} 分待っています。待機中: 権限の質問が画面に出ています",
    "bell.m.held.paused":
      "{name}: {n} 件のメッセージが {m} 分待っています。待機中: 圧縮のループのあと、続けるまで一時停止しています",
    "bell.m.held.stopped":
      "{name}: {n} 件のメッセージが {m} 分待っています。待機中: エージェントが動いていません",
    "bell.m.held.owner":
      "{name}: {n} 件のメッセージが {m} 分待っています。待機中: Den があなたが誰かを Hub にまだ問い合わせています",
    "bell.m.held.unread":
      "{name}: {n} 件のメッセージが {m} 分待っています。待機中: Den がエージェントの状態を時間内に読めませんでした",
    "bell.m.held.draft":
      "{name}: {n} 件のメッセージが {m} 分待っています。待機中: あなたがメッセージを入力中です。送るか消すと入ります",
    "bell.m.held.hub_tools":
      "{name}: {n} 件のメッセージが {m} 分待っています。待機中: Hub のツールが読み込まれていません。再起動してください",
    "bell.m.hubNoAnswer":
      "{name}: Hub コメント {n} 件を入力しましたが、{m} 分たってもまだ返事がありません",
    "bell.m.crashLoop":
      "__DEN_TITLE__ の Web アプリが {m} 分間に {n} 回、正常に終了せずに止まりました。{s} 秒待ってから再起動しました",
    "bell.m.updateOut":
      "__DEN_TITLE__ {v} が出ました。都合のよいときに更新を許可してください (このインストールは {have})",
    "bell.m.updateRollbackFailed":
      "__DEN_TITLE__ を {v} に更新できず、元に戻す処理も失敗しました: __DEN_TITLE__ {from} は起動しない可能性があります。{root} でバージョンを {from} に戻し、そこで npm install を実行してください。理由: {why}",
    "bell.m.noMaintainer":
      "この __DEN_TITLE__ のバージョンを管理する人がいないため、新しいリリースには追従しません",
    "bell.m.teamMoved": "この __DEN_TITLE__ のバージョンが {v} になりました",
    "bell.m.teamMovedAsk":
      "この __DEN_TITLE__ のバージョンが {v} になりました。都合のよいときに更新を許可してください",
    "bell.m.settingsChanged":
      "この __DEN_TITLE__ の設定が変更されました。__DEN_TITLE__ の再起動が必要です",
    "bell.m.settingsBlocked":
      "この __DEN_TITLE__ の設定が変更されました: {why}",
    "bell.m.updateFailed": "__DEN_TITLE__ を {v} に更新できませんでした: {why}",
    "bell.m.updateWaits":
      "__DEN_TITLE__ の {v} への更新は待機中です: __DEN_TITLE__ エージェントがあなたの許可を待っています",
    "bell.m.hubAgentsReconnect":
      "エージェントが自分の作業に署名できるよう、Hub に接続し直してください",
    "bell.m.updateWaitsAsked":
      "__DEN_TITLE__ の {v} への更新は待機中です: __DEN_TITLE__ エージェントがあなたに質問しました",
    "bell.m.updateWaitsWhat":
      "__DEN_TITLE__ の {v} への更新は待機中です: __DEN_TITLE__ エージェントがあなたの許可を待っています: {what} ({since} から)",
    "bell.m.updatedSecurity":
      "{agent} があなたを待っている間に、__DEN_TITLE__ はセキュリティ修正のため更新されました。質問はまだ開いています",
    "bell.m.serviceBack": "再起動後、1 件のサービスを再開しました。",
    "bell.m.servicesBack": "再起動後、{n} 件のサービスを再開しました。",
    "bell.m.serviceBackFailed":
      "再起動後、1 件のサービスを再開しました。再開できなかったもの: {failed}。",
    "bell.m.servicesBackFailed":
      "再起動後、{n} 件のサービスを再開しました。再開できなかったもの: {failed}。",
    "bell.m.toolsNoteHeld":
      "__DEN_TITLE__ は {agent} の Hub ツールを再接続しました。その連絡は、{agent} のターミナルであなたが応答するまで待機します",
    "bell.m.toolsListFailed":
      "{agent} は Hub のツールを使えません。__DEN_TITLE__ が一度再起動した後も、ツールの一覧を取得できませんでした。Hub が直ったら、エージェント画面から再起動してください",
    "bell.m.backNoteHeld":
      "__DEN_TITLE__ が戻りました。{agent} への連絡は、{agent} のターミナルであなたが応答するまで待機します",
    "bell.m.restartedWhileWorking":
      "{agent} が作業中でしたが、__DEN_TITLE__ は更新を完了するために再起動しました",
    "bell.m.updateWaitsAskedWhat":
      "__DEN_TITLE__ の {v} への更新は待機中です: __DEN_TITLE__ エージェントがあなたに質問しました: {what} ({since} から)",
    "bell.m.pinNotCommitted":
      "__DEN_TITLE__ {v} はここで動いていますが、新しい固定バージョンがディストリビューションのフォルダーにコミットされていません",
    "bell.m.pinPushed":
      "__DEN_TITLE__ は {v} に更新されました: 固定バージョンはコミット ({sha}) され、プッシュされました",
    "bell.m.pinPushFailed":
      "__DEN_TITLE__ {v}: 固定バージョンはコミット ({sha}) されましたが、プッシュに失敗しました: {why}。__DEN_TITLE__ は次の更新チェックで再試行します",
    "bell.m.pinCommitFailed":
      "__DEN_TITLE__ {v}: __DEN_TITLE__ は固定バージョンをコミットできませんでした: {why}。次の更新チェックで再試行します",
    "bell.m.pinPrRenamed":
      "__DEN_TITLE__ は {v} に更新されました: 固定バージョンは {branch} のプルリクエストにあります。理由: {why}",
    "bell.m.pinPrOpened":
      "__DEN_TITLE__ は {v} に更新されました: 固定バージョンはプルリクエストにあります ({branch})",
    "bell.m.pinPrUnsigned":
      "__DEN_TITLE__ は {v} に更新されました: 固定バージョンはプルリクエストにあります ({branch})。ブランチは署名付きコミットを必須としていて、エージェントの署名鍵が未設定のためプッシュしていません (doctor に手順があります)",
    "bell.m.pinPushedBehind":
      "__DEN_TITLE__ は {v} に更新されました: 固定バージョンはプッシュしました ({sha}) が、ローカルのコピーは遅れていて未保存の変更があるため、pull して固定バージョンを取り込んでください",
    "bell.m.pinPrAhead":
      "__DEN_TITLE__ は {v} に更新されました: ローカルにプッシュしていないコミットがあるため、固定バージョンはプルリクエストにしました。#{n} を作成しました ({branch})",
    "bell.m.pinPrFallback":
      "__DEN_TITLE__ は {v} に更新されました: このブランチにはプルリクエストが必要なため、固定バージョンの #{n} を作成しました ({branch})",
    "bell.m.pinBranchPushed":
      "__DEN_TITLE__ {v}: 固定バージョンのブランチ {branch} はプッシュされました。プルリクエストを作成してください ({why})",
    "bell.m.pinHeld":
      "__DEN_TITLE__ {v}: 固定バージョンのコミットはあなたの許可を待っています",
    "bell.m.pinNotCommittedAllow":
      "__DEN_TITLE__ {v} はここで動いていますが、新しい固定バージョンがコミットされていません: __DEN_TITLE__ エージェントがあなたの許可を待っています",
    "bell.m.hubCommentsRejected":
      "Hub のコメントが届いていません: Hub がこのインストールのトークンを受け付けませんでした (設定 › Hub: 再接続)",
    "bell.m.hubCommentsForbidden":
      "Hub のコメントが届いていません: Hub がこのインストールへのコメント配信を拒否しました",
    "bell.m.hubCommentsRefused":
      "Hub のコメントが届いていません: Hub にこのインストール向けのコメント配信がありません",
    "bell.m.hubCommentsUnreachable":
      "Hub のコメントが届いていません: __DEN_TITLE__ から Hub に接続できません",
    "bell.m.hubCommentsClosed":
      "Hub のコメントが届いていません: Hub がコメントのストリームを何度も閉じています",
    "bell.m.hubCommentsSilent":
      "Hub のコメントが届いていません: コメントのストリームが途絶えました",
    "bell.m.hubCommentsStale":
      "Hub のコメントが届いていません: コメントのストリームは開いていますが、Hub に未送信のコメントがあります",
    "bell.m.rolledBack":
      "__DEN_TITLE__ {v} はここで起動せず、{from} に戻りました: {why}",
    "bell.m.turn": "{name} のターンが終わりました",
    "bell.m.said": "{name}: {text}",
    "bell.m.hub": "{name} が Hub のコメント {n} 件を終えました",
    "bell.m.hubOn": "{name} が {artifact} の Hub コメント {n} 件を終えました",
    "bell.now": "たった今",
    "bell.min": "{n} 分",
    "bell.h": "{n} 時間",
    "ag.hub.working": "Hub のコメント {n} 件に対応中",
    "ag.ctx.tag": "圧縮を繰り返しています",
    "ag.ctx.looping":
      "圧縮を繰り返しています: ここ数分で自動圧縮が {n} 回ありました。",
    "ag.ctx.causeFiles":
      "考えられる原因: 指示ファイルが {size} あり、コンテキストの {share}% を超えていて、圧縮のたびに読み込み直されます。最も大きいのは {path} ({big}) です。",
    "ag.ctx.causeOther":
      "考えられる原因: 圧縮のたびにコンテキストがすぐまたいっぱいになります (大きなツール出力や、ファイルをまるごと読んでいるなど)。",
    "ag.ctx.held": "解除するまで、このエージェントへの新しい配信は待ちます。",
    "ag.ctx.clear": "解除",
    "ag.ctx.clearHeld": "配信を再開",
    "ag.ctx.clearName": "{id} の圧縮の繰り返しを解除",
    "ag.ctx.cleared": "{id}: 解除しました",
    "ag.ins.tag": "指示ファイルが大きい",
    "ag.ins.tip":
      "指示ファイルが {size} あり、コンテキストの {share}% を超えています。最も大きいのは {path} ({big}) です。",
    "ag.hub.queued": "Hub のコメント {n} 件が待っています",
    "ag.hub.notAtPrompt": "待機中: エージェントが入力プロンプトにいません",
    "ag.hub.permission": "待機中: エージェントが許可を求めています",
    "ag.hub.allow": "許可する",
    "ag.draftWaiting":
      "{n} 件のメッセージが待機中: あなたの下書きの後に送られます",
    "ag.draftWaitingTip":
      "ここで入力している間、Den はこれらを保留します。メッセージを送るか消すと、順番に入ります。",
    "tx.asked": "依頼",
    "tx.result": "結果",
    "tx.error": "エラー",
    "tx.omitted": "以前の {n} 行は表示していません",
    "tx.empty": "まだ何もありません。",
    "tx.close": "閉じる",
    "tx.loading": "読み込み中…",
    "tx.failed": "読み取れませんでした: {err}",
    "hp.title": "ヘルパー ({n})",
    "hp.bar": "ヘルパー: {n}",
    "hp.barRunning": "ヘルパー: {n}、実行中 {r}",
    "hp.titlePlain": "ヘルパー",
    "hp.rowRunning": "実行中のヘルパー {n}",
    "hp.runningN": "実行中 {n}",
    "hp.chip": "ヘルパー {n}",
    "hp.counting": "ヘルパーを確認中…",
    "hp.groupOf": "{name} のヘルパー",
    "hp.open": "{what}、{status}: トランスクリプトを開く",
    "hp.dlg": "{name} のヘルパー",
    "hp.earlier": "以前の会話 ({n})",
    "hp.none": "この会話にヘルパーはいません。",
    "hp.clear": "完了をクリア",
    "hp.clearTip":
      "{name} の終了したヘルパー (完了・失敗・停止) をすべて隠します。実行中のものは残ります。",
    "hp.clearFailed": "クリアできませんでした: {err}",
    "hp.cleared": "クリア済みを表示 ({n})",
    "hp.allCleared": "終了したヘルパーはすべてクリア済みです。",
    "hp.unsupported":
      "このエージェントのランタイムは、起動したヘルパーを示せません。",
    "hp.workflow": "ワークフロー {name}",
    "hp.note":
      "ヘルパーはこのエージェントの中で動くため、Den は表示できますが、停止や指示はできません。変えたいときはエージェントに伝えてください。",
    "hp.st.running": "実行中",
    "hp.st.idle": "待機",
    "hp.st.done": "完了",
    "hp.st.failed": "失敗",
    "hp.st.stopped": "停止",
    "hub.rail": "Hub",
    "hub.railRejected":
      "Hub がこのインストールのトークンを受け付けません。設定 › Hub から再接続してください。",
    "hub.railForbidden":
      "Hub がこのインストールを許可していません。Hub の管理者に依頼してください（設定 › Hub）。",
    "hub.railNoToken":
      "まだ Hub に接続していません。設定 › Hub で接続してください。",
    "hub.railUnreachable":
      "Den は今 Hub に接続できません。設定 › Hub を確認してください。",
    "hub.railBadConfig":
      "Den の Hub 設定に問題があります。設定 › Hub を確認してください。",
    "hub.railBadUrl":
      "Hub のアドレスが https ではないため、Den は開きません。設定 › Hub を確認してください。",
    "ag.session": "シェル",
    "ag.empty":
      "左のエージェントを選ぶとターミナルが開きます。複数開くと並べて表示します（最大 4）。",
    "ag.none.scope": "{scope} にはまだエージェントはありません",
    "ag.none.projects": "プロジェクトにはまだエージェントはありません",
    "ag.none.picked":
      "{ws} にはまだエージェントがいません。起動して {ws} の設定を頼みましょう。",
    "ag.detach": "ペインを閉じる",
    "ag.to": "宛先: {name} · {ws}",
    "ag.toName": "宛先: {name}",
    "ag.detachName": "{id} のペインを閉じる（実行は続きます）",
    "ag.detached": "{id} のペインを閉じました。実行は続いています",
    "ag.open": "開く",
    "ag.openName": "{id} をエージェントで開く",
    "ws.openAgents": "エージェントで開く →",
    "ag.signin": "ターミナルを開くにはサインイン: {cli} web login を実行",
    "ag.revoked": "トークン失効",
    "ag.revokedTip":
      "トークンが失効しました（web logout --all）。新しいトークンを渡すには停止して再開するか、もう一度開始してください",
    "ag.switched": "{p} に切り替えました",
    "ag.exitedLine": "[ターミナルが終了しました{code}]",
    "ag.refusedUnknown": "サーバーがターミナルを拒否しました",
    "ag.refusedStatus": "サーバーがターミナルを拒否しました({status})",
    "ag.goWs": "プロジェクトで {ws} を開く",
    "ag.lost": "[切断: {why}]",
    "ag.reconnect": "再接続",
    "ag.reconnecting": "再接続しています…",
    "ag.reconnectGaveUp":
      "再接続できませんでした: {min} 分間に {n} 回試しました",
    "ag.notAnswering": "__DEN_TITLE__ が応答しません",
    "ag.path.download": "ダウンロード",
    "ag.path.open": "{ed} で開く",
    "ag.path.copy": "パスをコピー",
    "ag.path.downloading": "{name} をダウンロード中",
    "ag.path.noFile":
      "{name} はダウンロードできません: エージェントのプロジェクトやアップロードにあるファイルではありません",
    "ag.up.drop": "ドロップして {name} に添付",
    "ag.up.cant": "添付できません:{name} は実行されていません",
    "ag.up.cantConn":
      "添付できません:{name} はまだ接続されていません。少し待ってからもう一度お試しください。",
    "ag.up.miss":
      "ファイルはエージェントのペインにドロップすると添付されます。",
    "ag.up.sending": "送信中…",
    "ag.up.pct": "{n}%",
    "ag.up.done": "添付しました",
    "ag.up.attach": "添付",
    "ag.up.attachName": "{id} にファイルを添付",
    "ag.up.attachTip":
      "ファイルを添付: エージェントのマシンに送られ、そのパスがここに入力されます",
    "ag.size.follow": "別の表示のサイズ ({cols}×{rows})",
    "ag.size.take": "このサイズにする",
    "ag.noBackend":
      "ターミナルにはオプションの PTY モジュールが必要です（den-pty は使えません）。理由は {cli} doctor で確認できます",
    "ag.hostDown":
      "Den が時間内にターミナルホストに接続できなかったため、この一覧は古い可能性があります。数秒ごとに再試行しています。",
    "ag.noHost": "セッションホストは動いていません。まだ何も開始されていません",
    "ag.ws": "プロジェクト",
    "ag.pal": "エージェント › {ws} / {name}",
    "tm.pal": "ターミナル › {ws} / {name}",
    "ag.palStart": "エージェントを開始…",
    "n.serverAgent": "__DEN_TITLE__ エージェント",
    "ag.server": "サーバー",
    "pal.askServer": "__DEN_TITLE__ エージェントに聞く",
    "sa.sub.fresh":
      "__DEN_TITLE__ をセットアップしましょう。変更を許可するまで、読み取りだけを行います。",
    "sa.sub":
      "サーバーのことなら何でも：リポジトリの追加、失敗しているサービスの修正、設定の変更、動いているものの説明。",
    "sa.trust": "エージェントがフォルダー {folder} を信頼するか尋ねています。",
    "sa.trust.yes": "信頼する",
    "sa.trust.no": "今はしない",
    "sa.trust.wait": "ここかターミナルで答えるまで、エージェントは待ちます。",
    "sa.model": "モデル",
    "sa.login":
      "Claude からログインを求められたら、ここでログインしてください。そのあと {name} が始まります。",
    "sa.readsOnly":
      "__DEN_TITLE__ 自身のツールで変更し、コミットするのはディストリビューション自身のファイルだけです。変更はそのたびに、このブラウザーで先に確認します。",
    "sa.starting": "エージェントを起動しています…",
    "sa.idle": "{name} は動いていません。",
    "sa.start": "開始",
    "sa.fresh": "新しく始める",
    "sa.fresh.h": "新しく始めますか?",
    "sa.fresh.q": "{name} の会話を終了します。新しい会話を始めますか?",
    "sa.fresh.cancel": "キャンセル",
    "sa.fresh.go": "新しく始める",
    "sa.fresh.w": "新しい {name} を起動しています…",
    "sa.fresh.done": "完了: 新しい {name} が動いています。",
    "sa.fresh.fail": "新しい {name} を起動できませんでした。",
    "sa.failed": "起動しませんでした：{why}。",
    "sa.unread":
      "エージェントの状態を読めませんでした。Web サーバーは動いていますか？",
    "sa.none.h": "エージェントを動かせるランタイムがまだありません",
    "sa.none":
      "エージェントはランタイムカタログのエージェント CLI で動きます。1 つインストールして一度ログインし、このページを再読み込みしてください。",
    "sa.noTools": "まだ __DEN_TITLE__ のツールを使えません",
    "sa.manual.h": "自分でセットアップする",
    "sa.manual": "エージェントの各手順はコマンドでもできます。ターミナルで：",
    "sa.runsOn": "実行するランタイム",
    "sa.openAgents": "エージェントで開く",
    "sa.newProject": "新しいプロジェクト",
    "sa.saved": "保存しました。次回の起動から使われます。",
    "co.tabs": "エージェントの表示",
    "co.tab.terminal": "ターミナル",
    "co.tab.coach": "Coach",
    "co.run": "今すぐ実行",
    "co.runAgain": "もう一度実行",
    "co.running": "実行中…",
    "co.running.sub":
      "トランスクリプトを読んでいます：{total} 件中 {done} 件のエージェント。",
    "co.running.start": "実行を始めています。",
    "co.running.h": "この __DEN_TITLE__ のエージェントを読んでいます",
    "co.running.p":
      "実行が終わるとこのタブに表示されます。このページを離れてもかまいません。",
    "co.failed": "前回の実行は失敗しました：{when}",
    "co.failed.before":
      "何も保存されていません。前回の実行を表示しています：{when}。",
    "co.failed.none": "何も保存されていません。",
    "co.failed.table": "下の表は {when} のレポートのままです。",
    "co.none.h": "まだ実行していません",
    "co.none.sub":
      "手動で実行します。この __DEN_TITLE__ のエージェントを読むだけで、何も変えません。",
    "co.empty.h": "まだレポートはありません",
    "co.empty.p": "「今すぐ実行」を押してください。1〜2 分かかります。",
    "co.last": "前回の実行：{when}",
    "co.cost":
      "{model} で {tokens} トークンかかりました。{n} 件のエージェントを読みました。",
    "co.costNone": "モデルは使っていません。{n} 件のエージェントを読みました。",
    "co.off.h": "Coach はオフです",
    "co.off.sub": "実行するには Coach をオンにしてください。",
    "co.off.p":
      "Coach は、この __DEN_TITLE__ のエージェントがトークンをどう使っているかを読み、レポートを書きます。この __DEN_TITLE__ 自身のエージェントだけを読み、このマシンの外には何も送らず、何も変えません。",
    "co.off.how":
      "オンにするには：設定 → エージェント → Coach。「設定を開く」でそこへ直接移動します。",
    "co.openSettings": "設定を開く",
    "co.tile.window": "期間",
    "co.days": "{n} 日",
    "co.perDayShort": "{v} / 日",
    "co.range": "期間：{from} – {to}（{days} 日）",
    "co.showAs": "件数の表示",
    "co.total": "合計",
    "co.perDay": "1 日あたり",
    "co.col.agent": "エージェント",
    "co.col.calls": "呼び出し",
    "co.col.output_M": "出力トークン",
    "co.col.cache_read_B": "キャッシュ読み取り",
    "co.col.avg_context_k_main": "平均コンテキスト / 呼び出し",
    "co.col.compactions": "コンパクション",
    "co.col.rotations": "ローテーション",
    "co.col.conversations": "会話",
    "co.col.polls": "ポーリング",
    "co.col.denials": "拒否",
    "co.col.tool_error_pct": "ツールエラー",
    "co.col.correction_pct": "訂正",
    "co.card.calls": "呼び出し",
    "co.card.output": "出力",
    "co.noNumbers": "この期間の数値はありません",
    "co.foot":
      "この __DEN_TITLE__ が起動した、または取り込んだエージェントだけです。",
    "co.detail.sub": "{range} · 会話 {n} 件",
    "co.close": "閉じる",
    "co.conv.h": "会話（新しい順）",
    "co.noConv": "この期間の会話はありません。",
    "co.kind.start": "開始",
    "co.kind.fresh": "新規",
    "co.kind.rotation": "ローテーション",
    "co.kind.bring-in": "取り込み",
    "co.why.start": "最初の起動",
    "co.why.fresh": "新しい会話：新しく始める、または再起動",
    "co.why.rotation": "引き継ぎから再起動",
    "co.why.bring-in": "__DEN_TITLE__ の外から取り込み",
    "co.approx": "（時刻はおおよそ）",
    "co.mix.h": "モデルの内訳（呼び出し数）",
    "co.mix.main": "メインの呼び出し",
    "co.mix.sub": "サブエージェントの呼び出し",
    "co.mix.none": "呼び出しなし",
    "co.mix.opus": "Opus",
    "co.mix.sonnet": "Sonnet",
    "co.mix.haiku": "Haiku",
    "co.mix.other": "その他",
    "co.mix.part": "{model} {pct}",
    "co.mix.flagged": "{pct} が Opus。Coach が下で指摘しています",
    "co.perDayH": "1 日あたり",
    "co.perDayLine":
      "呼び出し {calls}/日 · 出力 {output}/日 · コンパクション {compactions}/日 · ローテーション {rotations}/日",
    "co.run.w": "Coach を実行しています…",
    "co.run.done": "完了：Coach のレポートができました。",
    "co.run.fail": "Coach の実行に失敗しました。",
    "co.tell.w": "エージェントに伝えています…",
    "co.tell.done": "伝言を送りました",
    "co.tell.fail": "伝言を送れませんでした",
    "co.dis.w": "閉じています…",
    "co.dis.done": "閉じました。",
    "co.dis.fail": "閉じられませんでした。",
    "co.ap.busy.w": "許可を求めています…",
    "co.ap.busy.done": "ベルに許可の依頼を送りました。",
    "co.ap.busy.fail": "許可を求められませんでした。",
    "co.undo.w": "元に戻しています…",
    "co.undo.done": "一覧に戻しました。",
    "co.undo.fail": "元に戻せませんでした。",
    "co.counts.w": "保存しています…",
    "co.counts.done": "保存しました。",
    "co.counts.fail": "件数の表示を保存できませんでした。",
    "co.on.w": "コーチをオンにしています…",
    "co.on.done": "コーチはオンです",
    "co.on.fail": "コーチをオンにできませんでした",
    "co.off.status": "オフ",
    "co.f.h": "気づいたこと",
    "co.f.count":
      "今回の実行で {n} 件。Coach は読んで報告するだけで、何も変えません。",
    "co.f.col.finding": "内容",
    "co.f.col.agent": "エージェント",
    "co.f.col.why": "Coach がそう言う理由",
    "co.im.improve": "改善",
    "co.im.tell": "{agent} に伝える",
    "co.im.told": "{agent} に伝えています。手が空いたら読みます。",
    "co.im.tellFail": "{agent} に伝えられませんでした。動いていますか？",
    "co.im.allow": "許可する",
    "co.im.times": "{n} 回拒否",
    "co.im.line": "下のペルソナ行で対応",
    "co.im.commands": "コマンド",
    "co.im.days": "過去 {days} 日間。",
    "co.im.noCommands": "過去 {days} 日間に拒否されたコマンドはありません。",
    "co.im.lines": "{persona} ペルソナに追加する行",
    "co.im.files": "読めなかったファイル",
    "co.im.files.lead":
      "過去 {days} 日間に Read が {n} 回拒否されました。パスは最大 3 件です:",
    "co.im.files.none":
      "過去 {days} 日間に Read が {n} 回拒否されました。Den はどのファイルかを保存していません。",
    "co.im.hidden":
      "このファイルはどの設定でも開けないため、許可するものはありません。",
    "co.ap.will": "適用すると:",
    "co.ap.will.line":
      "上の行を {persona} ペルソナに追加します。{agent} は次回の起動から従います。",
    "co.ap.will.lines":
      "上の {n} 行を {persona} ペルソナに追加します。{agent} は次回の起動から従います。",
    "co.ap.will.files":
      "どの設定でも開けないファイルを要求しないよう {agent} に伝えます。",
    "co.ap.will.allow":
      "{agent} が {rule} を確認なしで実行できるようにします。",
    "co.im.read": "{agent} に {path} の読み取りを許可する",
    "co.im.read.file": "{agent} に {path} の読み取りを許可する（このファイルのみ）",
    "co.im.read.link": "{agent} のサンドボックス設定",
    "co.im.worktrees": "エージェントはこのプロジェクトのすべてのワークツリーを読めます。",
    "co.ap.will.read": "{agent} に {path} の読み取りを許可します。{agent} が読める範囲が広がるため、先にベルで許可を求めます。",
    "co.ap.undone.cut": "元に戻しました。{agent} は {paths} を読めなくなりました。",
    "co.ap.undone.still": "元に戻しましたが、{agent} はまだ {paths} を読めます。",
    "co.ap.undone.remove": "設定で削除",
    "co.ap.undone.back": "元に戻しました。{agent} に {paths} を読ませるリクエストは取り下げました。",
    "co.ap.waiting.reads": "{paths} の読み取りはあなたの許可待ちです。",
    "co.ap.waiting.reads.lines": "ペルソナの行は追加されました。{paths} の読み取りはあなたの許可待ちです。",
    "co.im.noAllow": "ここでは許可できません。許可できるのはコマンドだけです。",
    "co.im.editLabel": "追加する文章",
    "co.ap.done": "完了しました。{agent} は次の起動からこれに従います。",
    "co.ap.undo": "元に戻す",
    "co.ap.undoRefused": "元に戻しませんでした：この変更で追加された行が編集されています。",
    "co.ap.openPersona": "ペルソナ {persona} を開く",
    "co.ap.undoLost": "元に戻しませんでした：古い Den が行った変更で、変更前のペルソナが保存されていません。",
    "co.ap.changeBack": "ペルソナで元に戻してください。",
    "co.ap.removeThese": "次の行を削除してください：",
    "co.ap.changeThis": "次の行を削除すると、ペルソナは既定のモデルに戻ります：",
    "pe.gone": "{persona} というペルソナはもうありません。",
    "co.ap.undoFail":
      "元に戻せませんでした。ペルソナが変更された可能性があります。",
    "co.unap.w": "元に戻しています",
    "co.unap.done": "元に戻しました",
    "co.im.copy":
      "このペルソナのあなた用コピーを保存します。Den の更新でコピーは変わりません。",
    "co.im.next": "{agent} は次の起動からこれに従います。",
    "co.im.done.pending":
      "{when} に改善しました。数値が動いたかは次の実行でわかります。",
    "co.im.done.down":
      "{when} に改善しました。数値は {was} から {now} になりました。",
    "co.im.done.up":
      "{when} に改善しました。数値は {was} から {now} になりました。",
    "co.im.done.same": "{when} に改善しました。数値は {now} のままです。",
    "co.im.done.cleared": "{when} に改善しました。基準を下回りました。",
    "co.ap.change.ask_r12":
      "{agent} のペルソナ（{persona}）に、わかりやすい質問のルールを追加します。",
    "co.ap.change.polling":
      "{agent} のペルソナ（{persona}）に、ポーリングせず長いジョブを待つよう伝えます。",
    "co.ap.change.denials":
      "{agent} のペルソナ（{persona}）ができること、または求めることを変えます。",
    "co.ap.now.ask_r12": "{persona} に新しい指示が入りました。",
    "co.ap.now.polling": "{persona} に新しい指示が入りました。",
    "co.ap.now.denials": "{persona} に変更が入りました。",
    "co.ap.rev.ask_r12": "はい：{persona} のペルソナを編集します。",
    "co.ap.rev.polling": "はい：{persona} のペルソナを編集します。",
    "co.ap.rev.denials": "はい：{persona} のペルソナを編集します。",
    "co.ap.change.msg_repeat":
      "{agent} のペルソナ（{persona}）に、メッセージは一度だけ送り、連絡を待つよう伝えます。",
    "co.ap.change.ask_wait":
      "{agent} のペルソナ（{persona}）に、まず答えを持つエージェントに聞き、質問をまとめるよう伝えます。",
    "co.ap.change.repeat_ask":
      "{agent} のペルソナ（{persona}）に、各タスクを書き留め、繰り返された訂正をルールにするよう伝えます。",
    "co.ap.change.trivial_ask":
      "{agent} のペルソナ（{persona}）に、小さな判断は自分で行い、あなたが決めることだけを聞くよう伝えます。",
    "co.ap.change.relay":
      "{agent} のペルソナ（{persona}）に、伝える依頼が誰のものかを示し、あなたが決めた後にだけ決定を送るよう伝えます。",
    "co.ap.now.msg_repeat": "{persona} に新しい指示が入りました。",
    "co.ap.now.ask_wait": "{persona} に新しい指示が入りました。",
    "co.ap.now.repeat_ask": "{persona} に新しい指示が入りました。",
    "co.ap.now.trivial_ask": "{persona} に新しい指示が入りました。",
    "co.ap.now.relay": "{persona} に新しい指示が入りました。",
    "co.ap.rev.msg_repeat": "はい：{persona} のペルソナを編集します。",
    "co.ap.rev.ask_wait": "はい：{persona} のペルソナを編集します。",
    "co.ap.rev.repeat_ask": "はい：{persona} のペルソナを編集します。",
    "co.ap.rev.trivial_ask": "はい：{persona} のペルソナを編集します。",
    "co.ap.rev.relay": "はい：{persona} のペルソナを編集します。",
    "co.ap.apply": "適用",
    "co.ap.proposed": "提案する変更: {change}",
    "co.ap.change.subagent_fork":
      "{agent} のペルソナ（{persona}）に、調査と確認には fork ではなく汎用サブエージェントを使うよう指示します。",
    "co.ap.change.subagent_opus":
      "{persona} のサブエージェントのモデルを Sonnet にします。",
    "co.ap.rev.subagent_fork": "はい：{persona} のペルソナを編集してください。",
    "co.ap.rev.subagent_opus": "はい: {persona} のペルソナで元に戻せます。",
    "co.ap.now.subagent_fork": "{persona} に新しい指示が入りました。",
    "co.ap.now.subagent_opus":
      "{persona} のサブエージェントのモデルは Sonnet になりました。",
    "co.ap.none": "この指摘には Coach が提案する変更はありません。",
    "co.ap.waiting": "許可待ち",
    "co.ap.waiting.line":
      "まだ何も変わっていません。ベルで人が許可する必要があります。",
    "co.ap.openBell": "ベルを開く",
    "co.ap.applied": "適用済み",
    "co.ap.applied.by":
      "{by} が {when} に許可しました。{now} Coach が次の実行で確認します。",
    "co.ap.applied.at":
      "{when} に許可されました。{now} Coach が次の実行で確認します。",
    "co.ap.denied": "拒否",
    "co.ap.denied.by":
      "{by} が {when} に拒否しました。何も変わっていません。指摘は残ります。",
    "co.ap.denied.at":
      "{when} に拒否されました。何も変わっていません。指摘は残ります。",
    "co.ap.failed": "失敗",
    "co.ap.failed.line":
      "適用できませんでした: {reason}。何も変わっていません。",
    "co.ap.failed.none": "適用できませんでした。何も変わっていません。",
    "co.ap.again": "もう一度適用",
    "co.ap.retry": "再試行",
    "co.ap.fail":
      "「{title}」の適用を依頼できませんでした。もう一度お試しください。",
    "co.ap.live.waiting": "「{title}」: 許可待ちです。",
    "co.ap.live.applied": "「{title}」: 適用されました。",
    "co.ap.live.denied": "「{title}」: 拒否されました。何も変わっていません。",
    "co.ap.live.failed": "「{title}」: 失敗しました。何も変わっていません。",
    "bell.coach.asks":
      "__DEN_TITLE__ エージェントが {persona} の変更を依頼しています",
    "bell.coach.from": "Coach の指摘「{title}」から。",
    "bell.coach.change": "変更",
    "bell.coach.why": "理由",
    "bell.coach.rev": "元に戻せるか",
    "co.f.dismiss": "閉じる",
    "co.ms.views": "Coach の表示",
    "co.ms.view.findings": "指摘",
    "co.ms.view.measures": "指標",
    "co.ms.week.earlier": "前の週",
    "co.ms.week.later": "次の週",
    "co.ms.project": "プロジェクト",
    "co.ms.project.all": "すべてのプロジェクト",
    "co.ms.agent": "エージェント",
    "co.ms.agent.all": "すべてのエージェント",
    "co.ms.soFar": "今週のここまで。",
    "co.ms.local": "このマシンで集計します。どこにも送信しません。",
    "co.ms.tokens": "トークン",
    "co.ms.waiting": "待ち時間",
    "co.ms.input": "入力",
    "co.ms.output": "出力",
    "co.ms.hit": "キャッシュヒット率",
    "co.ms.cacheRead": "キャッシュ読み取り",
    "co.ms.cacheWrite": "キャッシュ書き込み",
    "co.ms.person": "人を待つ",
    "co.ms.queue": "テストの順番待ち",
    "co.ms.idle": "待機",
    "co.ms.all": "全トークン",
    "co.ms.none": "まだデータがありません",
    "co.ms.none.input": "エージェントは動いていません。",
    "co.ms.none.output": "エージェントは動いていません。",
    "co.ms.none.hit": "エージェントは動いていません。",
    "co.ms.none.cacheRead": "エージェントは動いていません。",
    "co.ms.none.cacheWrite": "エージェントは動いていません。",
    "co.ms.none.person": "この週の記録はありません。",
    "co.ms.none.queue": "順番待ちを通ったテストはありません。",
    "co.ms.none.idle": "エージェントは動いていません。",
    "co.ms.before": "前の週: {value}",
    "co.ms.before.none": "なし",
    "co.ms.person.n": "質問と承認 {n} 件",
    "co.ms.idle.n": "{n} 分を超える間隔",
    "co.ms.releases": "リリース",
    "co.ms.releases.sub": "GitHub で公開されたリリースから求める DORA の 4 指標です。",
    "co.ms.freq": "リリース数",
    "co.ms.lead": "最初のコミットからリリースまで",
    "co.ms.fail": "失敗したリリース",
    "co.ms.fix": "修正までの時間",
    "co.ms.none.freq": "公開されたリリースはありません。",
    "co.ms.none.lead": "このコンピューターのクローンに、リリースのタグがありません。",
    "co.ms.none.fail": "どのリリースが以前の修正なのか、Den はまだ判別できません。次の段階で対応します。",
    "co.ms.none.fix": "どのリリースが以前の修正なのか、Den はまだ判別できません。次の段階で対応します。",
    "co.ms.releases.agent": "リリースはエージェントごとではなく、プロジェクトごとに数えます。",
    "co.ms.releases.project": "プロジェクトを見る",
    "co.ms.releases.empty": "公開されたリリースはありません。",
    "co.ms.releases.uncounted": "Coach はこの週のリリースをまだ読み取っていません。",
    "co.ms.releases.signin": "Den は GitHub にサインインしていません。次の実行で再試行します。",
    "co.ms.releases.access": "GitHub が Den にリリースへのアクセスを許可しませんでした。次の実行で再試行します。",
    "co.ms.releases.offline": "このコンピューターがオフラインで、Den は GitHub に接続できませんでした。次の実行で再試行します。",
    "co.ms.releases.budget": "GitHub の 1 時間あたりの上限が残りわずかだったため、Den はリリースを読み取りませんでした。次の実行で再試行します。",
    "co.ms.releases.unknown": "Den は GitHub からリリースを読み取れませんでした。次の実行で再試行します。",
    "co.ms.releases.settings": "設定 › GitHub",
    "co.ms.idle.change": "変更",
    "co.ms.byAgent": "エージェント別",
    "co.ms.byAgent.sub": "エージェントを選ぶとその指標だけを表示します。ダッシュは数えるものがないことを示します。",
    "co.ms.notCounted": "この週は何も集計されていません。",
    "co.ms.goto": "{week} へ",
    "co.pg.h": "コーチ",
    "co.pg.sub":
      "この __DEN_TITLE__ のエージェントの働き方を見て、変更を提案します。自分では何も変えません。",
    "co.pg.today": "今日 {time}",
    "co.pg.tomorrow": "明日 {time}",
    "co.pg.run.ran": "{last} に実行しました。",
    "co.pg.run.none": "次の実行は予定されていません。",
    "co.pg.run.set": "実行時刻を設定",
    "co.pg.run.line": "前回の実行は{last}。次回は{next}。",
    "co.pg.run.never": "次回の実行は{next}。",
    "co.pg.first":
      "コーチはまだ実行されていません。この __DEN_TITLE__ のエージェントの直近7日間の働き方（あなたへの質問、拒否、ポーリング、トークン）を読み、変える価値のあることを一覧にします。自分では何も変えません。以後は毎朝 {time} に実行します。",
    "co.pg.running":
      "この __DEN_TITLE__ のエージェントを読んでいます：{done} / {total}。このページを離れても大丈夫です。",
    "co.pg.failed":
      "{when} の実行は失敗しました：{agent} の記録を読み込めませんでした（{reason}）。",
    "co.pg.failed.retry": "もう一度実行すると、たいてい直ります。",
    "co.pg.failed.noretry": "直るまでは、もう一度実行しても変わりません。",
    "co.pg.failed.general": "{when} の実行は完了しませんでした。",
    "co.pg.failed.shown": "前回うまくいった一覧を表示しています。",
    "co.pg.off":
      "コーチはオフです。オンにすると、毎朝、変える価値のあることの短い一覧が届きます。",
    "co.pg.turnOn": "オンにする",
    "co.pg.worth": "やる価値のあること",
    "co.pg.also": "変更するものなし",
    "co.pg.also.sub":
      "Coach が気づきましたが、設定では直せません。「伝える」はエージェントにメモを一度だけ送ります。",
    "co.pg.applied": "適用済み {when}",
    "co.pg.told": "{when}に{agent}へ送信",
    "co.pg.earlier": "これまでの変更の結果",
    "co.pg.numbers": "すべての数字、{from} – {to}・{n} 件のエージェント",
    "co.pg.noworth": "今週は変える価値のあることはありません。",
    "co.pg.notrunning": "停止中",
    "co.pg.start": "{agent} を起動",
    "co.pg.told.waits": "{when} に送信 · {agent} の起動を待っています",
    "co.pg.tell": "伝える",
    "co.pg.where": "{agent} · {project}",
    "co.pg.improved": "{when} に改善：{change}。",
    "co.pg.worse": "{when} の変更後に悪化：{change}。",
    "co.pg.same": "{when} から変化なし：{now} のままです。",
    "co.pg.pending": "{when} に改善。まだ再計測されていません。",
    "co.pg.cleared": "{when} に改善。基準を下回りました。",
    "co.pg.down.per_day": "1日あたり {was} から {now} に減少",
    "co.pg.up.per_day": "1日あたり {was} から {now} に増加",
    "co.pg.down.percent": "{was}% から {now}% に低下",
    "co.pg.up.percent": "{was}% から {now}% に上昇",
    "co.pg.down.minutes": "{was} 分から {now} 分に短縮",
    "co.pg.up.minutes": "{was} 分から {now} 分に増加",
    "co.pg.down.mb": "{was} MB から {now} MB に縮小",
    "co.pg.up.mb": "{was} MB から {now} MB に増大",
    "co.pg.down.count": "{was} から {now} に減少",
    "co.pg.up.count": "{was} から {now} に増加",
    "co.pg.earlier.line": "{what}：{when} の改善以降、{change}。",
    "co.pg.did.subagent_fork": "fork での Opus 呼び出しが減ります",
    "co.pg.did.subagent_opus": "高価なモデルの利用が減りました",
    "co.pg.did.polling": "ポーリングが減りました",
    "co.pg.did.no_rotation": "記憶の圧縮が減りました",
    "co.pg.did.denials": "拒否が減りました",
    "co.pg.did.transcript_size": "会話ファイルが小さくなりました",
    "co.pg.did.ask_r12": "質問がわかりやすくなりました",
    "co.pg.did.ask_wait": "待ち時間が減りました",
    "co.pg.did.msg_repeat": "同じメッセージの再送が減りました",
    "co.pg.did.msg_no_reply": "返事のないメッセージが減りました",
    "co.pg.did.repeat_ask": "同じことを繰り返し頼むことが減りました",
    "co.pg.did.trivial_ask": "小さな質問が減りました",
    "co.pg.did.relay": "あなたの依頼を自分の依頼として伝えることが減りました",
    "co.pg.reason.file_being_written": "ファイルが書き込み中だったためです",
    "co.pg.reason.record_missing": "記録が見つからないためです",
    "co.pg.reason.read_failed": "Den には原因が分かりませんでした",
    "co.pg.title.subagent_fork":
      "{agent} は fork サブエージェントで Opus を使っています",
    "co.pg.title.subagent_opus":
      "{agent} は小さな作業に一番高いモデルを使っています",
    "co.pg.title.polling": "{agent} は何度も確認しています",
    "co.pg.title.no_rotation": "{agent} は長く動き続けています",
    "co.pg.title.denials": "{agent} は1日に{n}回拒否されています",
    "co.pg.title.denialsOnce": "{agent} は1日に{n}回拒否されています",
    "co.pg.title.denials.any": "{agent} はよく拒否されています",
    "co.pg.title.transcript_size": "{agent} の会話ファイルが大きすぎます",
    "co.pg.title.ask_r12": "{agent} の質問が分かりにくいです",
    "co.pg.title.ask_wait": "{agent} はあなたの返事を長く待っています",
    "co.pg.title.msg_repeat": "{agent} は同じメッセージをまた送っています",
    "co.pg.title.msg_no_reply": "{agent} のメッセージに返事がありません",
    "co.pg.title.repeat_ask": "{agent} に同じことをもう一度頼むことになりました",
    "co.pg.title.trivial_ask": "{agent} は自分で決められることを聞いています",
    "co.pg.title.relay": "{agent} はあなたの依頼を自分の依頼として伝えています",
    "co.pg.cost.stops":
      "断られるたびに、あなたが答えるまで止まります。週に約 {n} 回の停止です。",
    "co.pg.cost.extra_calls":
      "長い作業が終わったかの確認に、週に約{n}回の余分な呼び出しをしています。",
    "co.pg.cost.unclear_asks":
      "今週の質問{of}件のうち{n}件が分かりにくいものでした。",
    "co.pg.cost.slow_answers": "今週、{n} 件の返事が長く待たされました。",
    "co.pg.cost.repeated_messages":
      "今週、{n}件のメッセージが2回送られました。相手のエージェントはそのたびに読み直します。",
    "co.pg.cost.unanswered_messages":
      "今週、{n} 件のメッセージに返事がありませんでした。",
    "co.pg.cost.megabytes":
      "会話ファイルは {n} MB で、読み直すたびにコストが増えます。",
    "co.pg.cost.repeated_asks": "今週、同じことをもう一度頼んだことが {n} 回ありました。",
    "co.pg.cost.small_asks": "今週、自分で決められたのに聞かれたことが {n} 件ありました。",
    "co.pg.cost.passed_on": "今週、あなたの依頼を自分の依頼として伝えたことが {n} 回ありました。",
    "co.pg.cost.compactions":
      "この会話で記憶が{n}回切り詰められ（上限{limit}回）、そのたびにファイルを読み直します。引き継ぎから再起動すると新しく始められます。",
    "co.pg.cost.fork_calls":
      "週に {n} 件の fork 呼び出しが Opus を使いました。汎用サブエージェントならペルソナのモデルを使います。",
    "co.pg.cost.dear_calls":
      "必要以上に高いモデルへの呼び出しが週に {n} 回あります。",
    "co.f.undo": "元に戻す",
    "co.f.toast": "「{title}」を閉じました。",
    "co.f.fail": "「{title}」を閉じられませんでした。もう一度お試しください。",
    "co.f.none":
      "今週は目立つことはありませんでした。限度を超えたエージェントはいません。",
    "co.f.dismissedN": "{n} 件を閉じました",
    "co.f.show": "表示",
    "co.f.hide": "隠す",
    "co.f.dismissedAt": "{when} に閉じました",
    "co.f.subagent_fork.t":
      "{agent} は fork サブエージェントで Opus を使っています",
    "co.f.subagent_fork.why":
      "サブエージェント呼び出し {forks} 件が fork で Opus を使いました。モデル設定で変えられる {calls} 件とは別に数えています。fork は常に親のモデルで動きます。",
    "co.f.subagent_opus.t":
      "{agent} はサブエージェントを Opus で動かしています",
    "co.f.subagent_opus.why":
      "サブエージェント呼び出し {calls} 件のうち {n}% が Opus で、限度の {line}% を超えています。ペルソナのサブエージェントモデルを Sonnet にすると、調査や確認が安いモデルで動きます。",
    "co.f.polling.t": "{agent} はポーリングが多い",
    "co.f.polling.why":
      "1 日 {n} 回のポーリングで、限度の {line} を超えています。長い処理をポーリングで待つと毎回呼び出しがかかります。バックグラウンドで動かして知らせを待てばかかりません。",
    "co.f.no_rotation.t": "{agent} はローテーションしていません",
    "co.f.no_rotation.why":
      "この会話でコンパクションが {n} 回あり、上限の {line} を超えています。そのたびに失った文脈をエージェントが読み直します。引き継ぎから再起動すると小さく始められます。",
    "co.f.denials.t": "{agent} はよく拒否されています",
    "co.f.denials.why":
      "1 日 {n} 回拒否されていて、限度の {line} を超えています。何を繰り返し求めているか確認してください。承認できる許可ルールか、動き方の見直しかのどちらかです。",
    "co.f.transcript_size.t": "{agent} のトランスクリプトが大きい",
    "co.f.transcript_size.why":
      "この期間のトランスクリプトが {n} MB あり、限度の {line} MB を超えています。ローテーションするか、スクリーンショットをファイルに保存すると小さく保てます。",
    "co.f.ask_r12.t": "{agent} の質問がわかりにくい",
    "co.f.ask_r12.why":
      "あなたへの質問 {n} 件のうち、わかりやすいものは {pct}% で、限度の {line}% を下回っています。短い文、すべての ID の説明、決めることを番号付きのはい・いいえの質問にすると、わかりやすくなります。",
    "co.f.ask_wait.t": "{agent} の質問の待ち時間が長い",
    "co.f.ask_wait.why":
      "質問の回答待ちは中央値で {n} 分で、限度の {line} 分を超えています。別のエージェントが答えを持っているか、質問をまとめられるかもしれません。",
    "co.f.msg_repeat.t": "{agent} は同じメッセージを何度も送っています",
    "co.f.msg_repeat.why":
      "同じ内容をほかのエージェントに {n} 回送り直していて、限度の {line} に達しています。返事の見落としかループです。一度伝えて知らせを待てば十分です。",
    "co.f.msg_no_reply.t": "{agent} のメッセージに返事がありません",
    "co.f.msg_no_reply.why":
      "ほかのエージェントへのメッセージ {n} 件のうち {pct}% に返事がなく、限度の {line}% を超えています。答えを持つエージェントに送っているか、相手がメッセージを読んでいるか確認してください。",
    "co.f.repeat_ask.t": "{agent} に同じことを頼み直しています",
    "co.f.repeat_ask.why":
      "安いモデルの判断では、あなたの指示のうち {n} 件が前に頼んだことの頼み直しでした。頼んだことが済んでいないのかもしれません。",
    "co.f.trivial_ask.t": "{agent} は自分で決められることを聞いています",
    "co.f.trivial_ask.why":
      "安いモデルの判断では、あなたへの質問のうち {n} 件は自分で決められるものでした。",
    "co.f.relay.t": "{agent} はあなたの依頼を自分の依頼として伝えています",
    "co.f.relay.why":
      "安いモデルの判断では、メッセージのうち {n} 件があなたの依頼をほかのエージェントに自分の依頼として伝えていました。",
    "ag.cap":
      "ペインは最大 4 つです。{id} のペインを閉じました（実行は続きます）",
    "ag.layout": "レイアウト",
    "ag.l.focus": "フォーカス",
    "ag.l.tabs": "タブ",
    "ag.l.tile": "タイル",
    "ag.l.tip": "{name}（{key}）",
    "ag.hint.keys":
      "⌃⇧1 / ⌃⇧2 / ⌃⇧3 でレイアウトを切り替えます。⌘ クリック（Ctrl クリック）でリンクやパスを開きます。Alt+↑ / Alt+↓ でプロジェクト内のエージェントを移動します。",
    "ag.pal.layout": "レイアウト: {name}",
    "ag.copied": "コピーしました",
    "ag.linkHint": "{key}+クリックで開く",
    "ag.subagents": "サブエージェント: {model}",
    "ag.subagents.inherit": "ランタイムの設定",
    "ag.subagents.inheritFrom.persona":
      "Den はサブエージェントのモデルを指定しません: ペルソナの subagent_model が inherit です。Claude Code が決めるため、Explore はエージェント自身のモデルで動くことがあります。",
    "ag.subagents.inheritFrom.org":
      "Den はサブエージェントのモデルを指定しません: agents.subagents.model が inherit です。Claude Code が決めるため、Explore はエージェント自身のモデルで動くことがあります。",
    "ag.subagents.from.persona":
      "サブエージェント（Explore も）は {model} で動きます: ペルソナの subagent_model。",
    "ag.subagents.from.org":
      "サブエージェント（Explore も）は {model} で動きます: agents.subagents.model。",
    "ag.subagents.from.default":
      "サブエージェント（Explore も）は {model} で動きます: Den の既定値。agents.subagents.model かペルソナの subagent_model で変えられます。",
    "ag.signIn": "{label} で実行",
    "ag.signIn.tip":
      "{label} でサインインします。そのトークンはこのインストールのシークレットストアにあるので、ログアウト後も動き続けます。",
    "ag.hub.bound": "Hub で確認済み",
    "ag.hub.bound.tip":
      "自分のトークンで Hub を呼び出すので、Hub はその作業と承認をこのエージェント自身のものとして数えます。",
    "ag.hub.unbound": "Hub で未確認",
    "ag.hub.unbound.tip":
      "今はこのインストールのトークンで Hub を呼び出すため、Hub はその承認をインストールのものと区別できません。次に Hub を呼び出すとき、Den が Hub にこのエージェント専用のトークンを求めます。",
    "ag.tabs": "開いているターミナル",
    "ag.hint.focus":
      "クリックで 1 つのターミナルを表示します。Shift か ⌘ を押しながらクリックすると横に追加します。",
    "ag.hint.tabs":
      "クリックでターミナルをタブで開きます。タブをダブルクリックすると名前を変えられます。",
    "ag.hint.tile": "クリックでターミナルをタイルに追加します（最大 4）。",
    "ag.renameTip": "ダブルクリックで名前を変更",
    "ag.renameName": "{id} の名前を変更",
    "ag.rn.item": "名前を変更…",
    "ag.rn.title": "{id} の名前を変更",
    "ag.rn.name": "名前",
    "ag.rn.help":
      "タブ、行、ペインの見出しに表示されます。ID {id} は変わりません。ほかのエージェントからは、次の開始または再開から {peer} として見えます。空にすると {id} に戻ります。",
    "ag.rn.go": "名前を変更",
    "ag.rn.cancel": "キャンセル",
    "ag.job.h": "バックグラウンドのジョブが実行中です",
    "ag.job.q":
      "{id} が開始したバックグラウンドのジョブ（テスト実行など）がまだ実行中です（{min} 分）。それでも再起動しますか？ジョブは終了します。",
    "ag.job.go": "それでも再起動",
    "ag.job.held":
      "{id} が開始したバックグラウンドのジョブがまだ実行中のため、まだ再起動していません",
    "ag.mv.item": "別のプロジェクトへ移動…",
    "ag.ord.up": "上へ移動",
    "ag.ord.down": "下へ移動",
    "ag.ord.top": "先頭へ移動",
    "ag.ord.lands": "ここに移動: {of} 件中 {n} 番目",
    "ag.ord.grip": "ドラッグしてプロジェクト内の順番を変更",
    "ag.ord.gripOne": "ドラッグして {id} を移動",
    "ag.ord.moved": "{name} を {of} 件中 {n} 番目に移動しました",
    "busy.ordW": "{id} を移動しています…",
    "busy.ordS": "完了: {id} を移動しました。",
    "busy.ordF": "{id} を移動できませんでした。",
    "busy.pcW": "プロジェクトの色を保存しています…",
    "busy.pcS": "完了: プロジェクトの色を保存しました。",
    "busy.pcF": "プロジェクトの色を保存できませんでした。",
    "busy.delProjW": "{name} を削除しています…",
    "busy.delProjS": "{name} を削除しました。",
    "busy.delProjF": "{name} を削除できませんでした。",
    "gate.chip": "順番: {kind} · {who} · {at} まで",
    "gate.chipWaiting": " · {n} 件待ち",
    "gate.kind.browser": "ブラウザーテスト",
    "gate.kind.cpu": "単体テスト",
    "gate.popH": "このマシンのテスト実行",
    "gate.holds": "{kind} を実行中、{at} ごろまで",
    "gate.waits": "{kind} の実行待ち、{at} ごろから",
    "gate.padded": "見込み {est} 分。通常は {usual} 分ほどです",
    "gate.over": "見込みを過ぎています",
    "gate.none": "実行中や待機中のテストはありません。",
    "gate.end": "早めに終える",
    "gate.endT": "この順番を早めに終えますか?",
    "gate.endQ":
      "{label} の順番を終えますか?実行そのものは止まりません。次の実行が始まることがあります。",
    "gate.endGo": "順番を終える",
    "gate.rowHolds": "順番: {kind}",
    "gate.rowWaits": "順番待ち: {kind}",
    "gate.priority": "リリース優先: {reason}",
    "gate.priorityWaits": "リリース優先、前の実行の後: {reason}",
    "gate.onBox": "テストマシン {box} で",
    "gate.anyBox": "ここかテストマシンで",
    "gate.boxesH": "テストマシン",
    "gate.swapHold":
      "待機中: このマシンのスワップ使用量は {used} GB で {limit} GB を超えており、このマシンで別の実行が動いています。スワップが減るかその実行が終わると始まります",
    "gate.swapUsed": "スワップ使用量: {used} GB",
    "gate.memoryHold":
      "待機中: このマシンの空きメモリは {free}% で {limit}% を下回っており、このマシンで別の実行が動いています。メモリが空くかその実行が終わると始まります",
    "gate.memoryUnavailableHold":
      "待機中：メモリを読み取れません。ここで別の実行が進んでいる間は待ちます。読み取りが戻るか、その実行が終わると始まります",
    "gate.memoryUnavailable": "このマシン：メモリを読み取れません",
    "gate.memoryNotMeasured":
      "このマシン：このプラットフォームではメモリを測りません。メモリによる待機は適用されません",
    "gate.freeMemory": "このマシン: 空きメモリ {free}%",
    "gate.vms":
      "ここの仮想マシンが予約したメモリは {promised} GB (許容 {limit} GB)",
    "gate.vmsOver":
      "ここの仮想マシンが {promised} GB を予約し、許容の {limit} GB を超えています。メモリが足りなくなるおそれがあります",
    "gate.vmsNotCounted": "{runtime}: 数えていません (読み取れませんでした)",
    "gate.boxSlots": "{box}: ブラウザスロット {n} 個中 {held} 個使用中",
    "gate.boxHeld": "{box}: 保留中のため飛ばします ({reason})",
    "gate.boxDown": "{box}: 応答がないため飛ばします ({reason})",
    "gate.boxLow": "{box}: 空きメモリが少ないため飛ばします ({reason})",
    "gate.boxMemUnknown":
      "{box}: 空きメモリを読めないため飛ばします ({reason})",
    "gate.boxSkip": "{box} は使えません: {reason}",
    "gate.boxOff": "{box}: オフのため飛ばします",
    "gate.boxClosed": "{box}: 時間帯外のため飛ばします ({time} から)",
    "gate.yielded": "{to} に先を譲りました",
    "gate.class": "クラス: {name}",
    "gate.window": "時間帯 {window} を待っています",
    "gate.loadHoldCores":
      "待機中: このマシンの負荷は {load} で、{perCore} × {cores} コア ({limit}) を超えており、別の単体テストが動いています。負荷が下がるかその実行が終わると始まります",
    "gate.loadHold":
      "待機中: 負荷 {load} ≥ {limit}、リリース用の実行がブラウザー枠を使っています",
    "gate.startHold":
      "枠を確保済み。負荷 ({load}) が {limit} 未満に下がるまで開始を待っています",
    "gate.leftoversH": "実行の終了後に止めたもの",
    "gate.leftovers": "{label} ({cmd}) の残りのプロセス {n} 個",
    "gate.removedH": "実行の終了後に削除した使い捨てコンテナ",
    "gate.removed": "{label} のコンテナ {n} 個 ({images})",
    "gate.removedBare": "{label} のコンテナ {n} 個",
    "busy.pairW": "回答を保存しています…",
    "busy.pairS": "回答を保存しました。",
    "busy.pairF": "回答を保存できませんでした。",
    "busy.setUndoW": "設定を元に戻しています…",
    "busy.setUndoS": "設定を元に戻しました。",
    "busy.setUndoF": "設定を元に戻せませんでした。",
    "busy.gateEndW": "{name} の順番を終えています…",
    "busy.gateEndS": "{name} の順番を終えました。",
    "busy.gateEndF": "{name} の順番を終えられませんでした。",
    "busy.allowW": "許可しています…",
    "busy.allowS": "許可しました。",
    "busy.allowF": "許可できませんでした。",
    "busy.denyW": "拒否しています…",
    "busy.denyS": "拒否しました。",
    "busy.denyF": "拒否できませんでした。",
    "busy.rmSvcW": "{name} を外しています…",
    "busy.rmSvcS": "{name} を外しました。",
    "busy.rmSvcF": "{name} を外せませんでした。",
    "busy.addSvcW": "{name} を追加しています…",
    "busy.addSvcS": "{name} を追加しました。",
    "busy.addSvcF": "{name} を追加できませんでした。",
    "ag.orphan.one":
      "{names} にはプロジェクトがありません (削除されました)。⋯ › 別のプロジェクトへ移動… で割り当ててください。",
    "ag.orphan.many":
      "{n} 個のエージェントにプロジェクトがありません ({names})。削除されました。それぞれ ⋯ › 別のプロジェクトへ移動… で割り当ててください。",
    "ag.mv.title": "{id} を移動",
    "ag.mv.to": "移動先のプロジェクト",
    "ag.mv.helpStopped":
      "会話、フォルダー、名前、サービスはそのままです。次の再開は新しいプロジェクトで行われます。",
    "ag.mv.helpRunning":
      "会話、フォルダー、名前、サービスはそのままです。Den はターンの終了を待ち、移動先のプロジェクトのツールで再開します。",
    "ag.mv.now": "ターンの途中でも今すぐ移動",
    "ag.mv.go": "移動",
    "ag.mv.none": "移動できる別のプロジェクトがありません。",
    "ag.mv.pending": "{id} はターンの終了後に {ws} へ移動します。",
    "ag.mv.done": "{id} を {ws} へ移動しました。",
    "ag.where.logout": "ログアウトで停止",
    "ag.where.logoutTip":
      "デスクトップのログインで動いているため、ログアウトすると終了します。エージェントを動かし続けるには: 設定 › ログアウト後もエージェントを動かす、または {cli} service install --mode always (そこではエージェントは長期トークンでサインインします: {cli} agents token set)",
    "ag.where.bg": "GUI なし",
    "ag.where.bgTip":
      "デスクトップセッションの外で、ログアウト後も動き続けます。ログインキーチェーンと GUI アプリは使えません。1Password はサービスアカウントのトークン、ブラウザはヘッドレス、保護されたフォルダにはフルディスクアクセスが必要です ({cli} doctor)。",
    "ag.rt.ready": "{name} {version} を起動:",
    "ag.rt.readyNoVer": "{name} を起動:",
    "ag.rt.notFound": "{name} が見つかりません。",
    "ag.rt.searched": "検索した場所:",
    "ag.rt.more": "ほか {n} 件",
    "ag.rt.nowhere": "なし",
    "ag.rt.refused": "{name} を起動できません: {why}。",
    "ag.rt.fix":
      "インストールするか、{file} の {key} にパスを設定するか、{cmd} を実行してください。",
    "ag.rt.unknown": "ランタイム {id} はここにありません。",
    "ag.rt.denTools": "Den ツール: 近日対応",
    "ag.rt.ownCli":
      "プロジェクトで独自の CLI として動きます。Den のツールと権限モードは今後対応します。",
    "ag.rt.notInstalled": "未インストール",
    "ag.rt.needsArgv": "ペルソナに argv テンプレートがありません",
    "ag.rt.quarantined":
      "{name} を開始できません: macOS がこのコピーを隔離しているため、Den は実行しておらず、macOS の警告も出ていません:",
    "ag.rt.useOther": "見つかった別のコピーを使う:",
    "ag.rt.clearSelf":
      "または Den のマシンで自分で解除: そこでターミナルから一度実行し、macOS に聞かれたら許可します。Den が隔離を外すことはありません。",
    "ag.rt.copyPath": "パスをコピー",
    "ag.rt.openTerminal": "そこでターミナルを開く",
    "ag.rt.copied": "コピーしました",
    "ag.rt.copyByHand": "選択しました: ⌘C または Ctrl+C でコピーしてください",
    "ag.rt.openRuntimes": "設定 › ランタイムを開く",
    "ag.rt.checkAgain": "もう一度確認",
    "ag.rt.notDone": "うまくいきませんでした",
    "pj.expand": "プロジェクト一覧を展開",
    "gr.act.autostartOff": "自動起動: オフ (オンにする)",
    "gr.act.autostartOn": "自動起動: オン (オフにする)",
    "gr.act.clone": "クローン",
    "gr.act.cmd": "{cmd} を実行",
    "gr.act.copy": "アドレスをコピー",
    "gr.act.downDeps": "依存関係ごと停止",
    "gr.act.editor": "エディターで開く",
    "gr.act.logs": "ログ",
    "gr.act.logsPage": "ログで開く",
    "gr.act.open": "開く ↗",
    "gr.act.output": "出力ペインを表示",
    "gr.act.recheck": "状態を再確認",
    "gr.act.restart": "再起動",
    "gr.act.start": "開始",
    "gr.act.stop": "停止",
    "gr.act.syncFull": "同期 (停止、pull、セットアップ)",
    "gr.act.terminal": "リポジトリでターミナル",
    "gr.act.upDeps": "依存関係ごと開始",
    "gr.act.useLocal": "自分のローカルのチェックアウトを使う",
    "gr.act.useManaged": "管理クローンを使う",
    "gr.add": "追加",
    "gr.bar": "グラフの表示オプション",
    "gr.cardLabel": "{repo} の {name}、{status}。詳細を開きます。",
    "gr.cardLabelRemote":
      "{repo} の {name}、{status}、リモートで実行。詳細を開きます。",
    "gr.cards": "カード",
    "gr.cards.compact": "コンパクト",
    "gr.cards.detailed": "詳細",
    "gr.checkedN": "{n} 件のサービスを確認しました",
    "gr.checkedOne": "{id} を確認しました",
    "gr.closeDetails": "詳細を閉じる",
    "gr.collapse": "折りたたむ",
    "gr.collapseAll": "すべて折りたたむ",
    "gr.confirm": "確認: {label}",
    "gr.copied": "{id} をコピーしました",
    "gr.dependsOn": "依存先",
    "gr.details": "詳細",
    "gr.dir.down": "上から下",
    "gr.dir.right": "左から右",
    "gr.dock": "サイドパネルとして固定",
    "gr.expand": "展開",
    "gr.expandAll": "すべて展開",
    "gr.find": "検索",
    "gr.findPh": "サービス、リポジトリ…",
    "gr.fit": "全体表示",
    "gr.group": "グループ",
    "gr.group.app": "アプリケーション",
    "gr.group.owner": "リポジトリの所有者",
    "gr.group.org": "会社",
    "gr.grp.commands": "マニフェストのコマンド",
    "gr.grp.common": "その他の操作",
    "gr.grp.danger": "注意",
    "gr.grp.tools": "ツール",
    "gr.h.checking": "確認中…",
    "gr.h.none": "ヘルスチェックなし",
    "gr.h.notChecked": "未確認",
    "gr.h.reachable": "到達可能",
    "gr.h.unreachable": "到達不可",
    "gr.inProjects": "{id}: {list} に含まれます",
    "gr.k.application": "アプリケーション",
    "gr.k.branch": "ブランチ",
    "gr.k.check": "チェック",
    "gr.k.healthCheck": "ヘルスチェック",
    "gr.k.logsFrom": "ログの取得元",
    "gr.k.manifest": "マニフェスト",
    "gr.k.mode": "モード",
    "gr.k.onDisk": "ディスク上",
    "gr.k.opens": "開く先",
    "gr.k.placement": "配置",
    "gr.k.repo": "リポジトリ",
    "gr.k.role": "ロール",
    "gr.k.services": "サービス",
    "gr.k.starts": "起動",
    "gr.k.status": "状態",
    "gr.layout": "レイアウト",
    "gr.lg.click": "カードをクリックすると詳細を表示",
    "gr.lg.cross": "ローカル → リモート",
    "gr.lg.event": "イベント",
    "gr.lg.hard": "必須の依存関係",
    "gr.lg.intra": "リポジトリ内",
    "gr.lg.soft": "任意",
    "gr.location": "場所",
    "gr.log.ended": "ログのストリームが終了しました。",
    "gr.log.filter": "ログの行を絞り込む",
    "gr.log.filterPh": "行を絞り込む",
    "gr.log.pause": "一時停止",
    "gr.log.resume": "再開",
    "gr.log.waiting": "ログの行を待っています…",
    "gr.log.wrap": "折り返し",
    "gr.max": "グラフを最大化",
    "gr.maxTip": "グラフを最大化 (F)",
    "gr.missingTip": "不足: {list}",
    "gr.missingWhy": "宣言されていますが、このプロジェクトにはありません。",
    "gr.more": "その他",
    "gr.n.loading": "読み込み中…",
    "gr.n.noActivity":
      "まだ操作はありません。あなたやエージェントによる開始、再起動、同期がここに表示されます。",
    "gr.n.noneDeclared": "宣言なし",
    "gr.n.noneFound": "見つかりません",
    "gr.n.noneRemote": "ここにはありません: リモートで実行されます",
    "gr.n.nothing": "なし",
    "gr.n.nothingHere": "このプロジェクトにはありません",
    "gr.n.ownLog": "サービス自身のログファイル",
    "gr.n.remoteEnv": "リモート環境",
    "gr.n.unknown": "不明",
    "gr.noElk":
      "グラフのレイアウトライブラリを読み込めませんでした。ページを再読み込みしてください。解決しない場合は {cli} を再インストールしてください。",
    "gr.notClonedYet": "未クローン: 同期でクローンされます",
    "gr.okOf": "{ok}/{n} 正常",
    "gr.pinX": "{s} をピン留め",
    "gr.pl.allLocal": "すべてローカル",
    "gr.pl.allRemote": "すべてリモート",
    "gr.pl.hybrid": "ハイブリッド",
    "gr.pl.hybridList": "ハイブリッド: {list}",
    "gr.pl.local": "ローカル",
    "gr.pl.none": "実行環境なし",
    "gr.pl.remote": "リモート",
    "gr.pl.svcRuns": "{name} {runs}",
    "gr.popout": "ポップアップで開く",
    "gr.project": "プロジェクト",
    "gr.refused": "拒否: {reason}",
    "gr.remoteEnv": "リモート環境",
    "gr.remoteNote":
      "{env} で実行されます。開始、停止、ログはこのマシンではなく、そちらで行われます。",
    "gr.remoteNoteAcct":
      "{env} · {account} で実行されます。開始、停止、ログはこのマシンではなく、そちらで行われます。",
    "gr.remoteWhy": "{env} で実行されます。ここで開始するものはありません",
    "gr.remoteWhyAcct":
      "{env} ({account}) で実行されます。ここで開始するものはありません",
    "gr.repoDetails": "リポジトリの詳細",
    "gr.repoLabel":
      "{repo}、{status}、サービス {n} 件、正常 {ok} 件。詳細を開きます。",
    "gr.repos": "{n} 個のリポジトリ",
    "gr.resize": "ドラッグしてサイズを変更",
    "gr.restoreTip": "元に戻す (Esc)",
    "gr.role.entry": "エントリーポイント",
    "gr.role.infra": "インフラ",
    "gr.role.service": "サービス",
    "gr.roll.awaiting": "不明 (確認中)",
    "gr.roll.okExtra": "正常、{extra}",
    "gr.roll.redirect": "リダイレクト {n} 件",
    "gr.roll.state": "{state} (停止 {down} 件)",
    "gr.roll.unchecked": "{n} 件未確認",
    "gr.roll.unknown": "不明 (未確認)",
    "gr.roll.unknownWhy": "不明 ({why})",
    "gr.run": "実行",
    "gr.runs.local": "ローカル",
    "gr.runs.none": "なし",
    "gr.runs.remote": "リモート",
    "gr.sec.about": "概要",
    "gr.sec.aboutRepo": "概要",
    "gr.sec.commands": "コマンド",
    "gr.sec.connections": "接続",
    "gr.sec.health": "状態",
    "gr.sec.healthRoll": "状態",
    "gr.sec.missing": "不足している依存関係",
    "gr.sec.source": "取得元",
    "gr.services": "サービス {n} 件",
    "gr.st.down": "停止",
    "gr.st.healthy": "正常",
    "gr.st.unknown": "不明",
    "gr.starts.auto": "プロジェクトと一緒に",
    "gr.starts.demand": "必要なときだけ (自動起動オフ)",
    "gr.state.degraded": "低下",
    "gr.state.down": "停止",
    "gr.state.ok": "正常",
    "gr.state.unknown": "不明",
    "gr.tab.activity": "アクティビティ",
    "gr.tab.config": "設定",
    "gr.tab.logs": "ログ",
    "gr.tab.overview": "概要",
    "gr.tab.services": "サービス",
    "gr.tag.entry": "エントリー",
    "gr.tag.infra": "インフラ",
    "gr.tag.missing": "不足",
    "gr.tag.notCloned": "未クローン",
    "gr.unpinX": "{s} のピン留めを外す",
    "gr.usedBy": "利用元",
    "gr.vp":
      "サービスのグラフ。ドラッグでパン、スクロールで移動、Ctrl または Cmd + スクロールでズームします。",
    "gr.who.agent": "エージェント",
    "gr.who.you": "あなた",
    "gr.who.youVia": "あなた · {client} (未検証)",
    "gr.zoom": "ズーム",
    "gr.zoomIn": "拡大",
    "gr.zoomOut": "縮小",
    "gr.zoomReset": "ズームを 100% に戻す",
    "term.input": "ターミナルの入力",
    "term.tooMuch":
      "出力が多すぎて読み上げられません。行に移動して読んでください",
    "pj.title": "プロジェクト",
    "pj.collapse": "プロジェクト一覧を折りたたむ",
    "pj.loading": "読み込み中…",
    "pj.newPh": "new-project",
    "pj.newLabel": "新しいプロジェクトの名前",
    "pj.delete": "削除",
    "pj.activeTag": "(アクティブ)",
    "pj.openTerm": "ターミナルで開く",
    "pj.openEditor": "エディターで開く",
    "pj.moreActions": "その他の操作",
    "pj.moreFor": "{ws} のその他の操作",
    "pj.deactivate": "無効にする",
    "pj.activate": "有効にする",
    "pj.rename": "名前を変更",
    "pj.activateFirst": "先にこのプロジェクトを有効にしてください",
    "pj.noManaged": "このプロジェクトに管理対象のサービスはありません",
    "pj.active": "アクティブ",
    "pj.makeDefault": "デフォルトにする",
    "pj.deactivateLc": "無効にする",
    "pj.activateLc": "有効にする",
    "pj.activateDefault": "有効化してデフォルトにする",
    "pj.openGraph": "グラフで開く →",
    "pj.moreProject": "このプロジェクトのその他の操作",
    "pj.setup": "プロジェクト設定",
    "pj.renameDots": "名前を変更…",
    "pj.deleteDots": "削除…",
    "pj.project": "プロジェクト",
    "pj.up": "起動",
    "pj.down": "停止",
    "pj.restart": "再起動",
    "pj.poc.title": "窓口エージェント",
    "pj.poc.session": "会話 {n}",
    "pj.poc.running": "実行中",
    "pj.poc.stopped": "停止中",
    "pj.poc.always": "常にこの名前で応答します",
    "pj.poc.message": "メッセージ",
    "pj.poc.change": "変更",
    "pj.poc.none": "窓口エージェントは未設定です",
    "pj.poc.hint":
      "プロジェクトごとに1つです。常駐エージェントだけを選べます。",
    "pj.poc.current": "現在の会話",
    "pj.poc.reach": "この名前へのメッセージは、実行中の会話に届きます。",
    "pj.poc.send": "送信",
    "pj.setupBtn": "セットアップ",
    "pj.sync": "同期",
    "pj.addService": "サービスを追加",
    "pj.find": "検索",
    "pj.findPh": "リポジトリ、サービス…",
    "pj.groupBy": "グループ分け",
    "pj.group.none": "なし",
    "pj.group.app": "アプリケーション",
    "pj.group.owner": "リポジトリの所有者",
    "pj.group.org": "会社",
    "pj.reposIn": "{ws} のリポジトリ",
    "pj.th.repo": "リポジトリ",
    "pj.th.health": "状態",
    "pj.th.branch": "ブランチ",
    "pj.th.mode": "モード",
    "pj.th.lastRun": "前回のテスト",
    "pj.th.actions": "操作",
    "pj.addRepo": "リポジトリを追加",
    "addSvc.title": "サービスを追加: {ws}",
    "addSvc.filter": "リポジトリを絞り込む",
    "addSvc.filterPh": "リポジトリを絞り込む…",
    "addSvc.tab.local": "ローカル",
    "addSvc.tab.gh": "GitHub",
    "addSvc.sortBy": "並べ替え",
    "addSvc.sort.name": "名前",
    "addSvc.sort.project": "プロジェクト",
    "addSvc.loading": "読み込み中…",
    "addSvc.noLocal": "このマシンにリポジトリがありません",
    "addSvc.noResults": "一致するリポジトリがありません",
    "addSvc.added": "追加済み",
    "addSvc.group.dev": "開発者が管理",
    "addSvc.group.managed": "__DEN_TITLE__ が管理",
    "addSvc.ghLoading": "GitHub のリポジトリを読み込み中…",
    "addSvc.ghNoMatch": "「{q}」に一致するリポジトリがありません",
    "addSvc.ghNone": "GitHub のリポジトリがありません",
    "addSvc.noManifest": "マニフェストなし",
    "addSvc.group.supported": "__DEN_TITLE__ 対応",
    "addSvc.group.unsupported": "__DEN_MANIFEST_YML__ なし",
    "addSvc.refresh": "再読み込み",
    "addSvc.refreshTip": "GitHub のリポジトリ一覧をもう一度取得",
    "addSvc.refreshing": "再読み込み中…",
    "addSvc.manage": "管理",
    "addSvc.mode.dev": "開発者が管理",
    "addSvc.mode.managed": "管理対象",
    "addSvc.branch": "ブランチ",
    "addSvc.newBranch": "新しいブランチ",
    "addSvc.optional": "任意",
    "addSvc.add": "追加",
    "addSvc.done": "✓ {name} を追加しました",
    "addSvc.doneSetup": "✓ {name} を追加しました · セットアップ中(ログを確認)",
    "addSvc.missingDeps": "不足している依存関係: {deps}",
    "pj.validate.title": "マニフェストを検証",
    "pj.validate.path": "パスまたはディレクトリ",
    "pj.validate.pathPh": "/absolute/path/to/repo  または  /path/to/{file}",
    "pj.validate.go": "検証",
    "pj.validate.paste": "…または {file} の内容をここに貼り付け",
    "pj.checking": "確認中…",
    "pj.noRuntime": "実行環境なし",
    "pj.noRuntimeTip":
      "このリポジトリは何も実行しません。起動やヘルスチェックの対象はありません。エージェントはここで作業できます。",
    "pj.checkingTip": "最初のヘルスチェックを待っています",
    "pj.noUp": "{id} には up コマンドがありません",
    "pj.start": "開始",
    "pj.startX": "{id} を開始",
    "pj.stop": "停止",
    "pj.stopX": "{id} を停止",
    "pj.restartX": "{id} を再起動",
    "pj.logs": "ログ",
    "pj.logsX": "{id} のログ",
    "pj.useLocalX": "{repo}: ローカルを使う",
    "pj.useManagedX": "{repo}: 管理クローンを使う",
    "pj.useLocal": "ローカルを使う",
    "pj.useManaged": "管理クローンを使う",
    "pj.mode.dev-managed": "ローカル",
    "pj.mode.managed": "管理クローン",
    "set.ui.justNow": "たった今",
    "set.ui.minAgo": "{n} 分前",
    "set.ui.hAgo": "{n} 時間前",
    "set.ui.dAgo": "{n} 日前",
    "set.ui.viaGithubAs": "GitHub でサインイン (@{login})",
    "set.ui.viaGithub": "GitHub でサインイン",
    "set.ui.viaCode": "コードで承認",
    "set.ui.viaAgentView": "{agent} の読み取り専用の閲覧",
    "set.ui.viaClaim": "セットアップリンクで登録",
    "set.ui.viaLink": "一回限りのリンクでサインイン",
    "set.ui.unknownBrowser": "不明なブラウザ",
    "set.ui.deviceOn": "{os} の {browser}",
    "set.ui.aBrowserOn": "{os} のブラウザ",
    "set.ui.tzBrowser": "ブラウザのタイムゾーン ({zone})",
    "set.ui.created": "{ago} に作成",
    "set.ui.fromAt": "{from} から ({name})",
    "set.ui.lastSeen": "最終確認 {ago}",
    "set.ui.ownerIs": "オーナー:",
    "set.ui.unlink": "リンクを解除",
    "set.ui.noOwner": "この Den にはまだオーナーの ID がありません。",
    "set.ui.linkGithub": "GitHub アカウントをリンク", // words-ok: the en string's own word, translated
    "set.ui.noClient":
      "リンクには GitHub App のクライアント ID が必要ですが、設定されていません。config/local/user.yml で {key} を設定し、サーバーを再起動してください。", // words-ok: the en string's own word, translated
    "set.ui.linkFailed": "リンクに失敗しました。もう一度お試しください。",
    "set.ui.noAnswer": "サーバーが応答しませんでした。もう一度お試しください。", // words-ok: the en string's own word, translated
    "set.ui.enterCode":
      "{link} でこのコードを入力し、アプリを承認してください。権限は一切求めません。",
    "set.ui.openGithub": "GitHub を開く",
    "set.ui.waitingGithub": "GitHub を待っています…",
    "set.ui.ownerSignedIn": "オーナーはサインイン中にのみ表示されます。",
    "set.ui.noDevices":
      "リンク済みのデバイスはありません。GitHub でサインインしたブラウザ、コードで承認されたブラウザ、一回限りのリンクを開いたブラウザがここに表示されます。",
    "set.ui.thisDevice": "このデバイス",
    "set.ui.revoke": "取り消す",
    "set.ui.signOutAll": "すべてからサインアウト",
    "set.ui.signOutAllB":
      "この端末を含む、すべてのブラウザーとスマートフォンからサインアウトします。それぞれ、いつもの方法でもう一度サインインします。",
    "set.ui.signOutRotate":
      "サインイン用のシークレットも置き換えます。実行中のエージェントは再起動するまで止まります。",
    "set.ui.signOutAllW": "すべてからサインアウトしています…",
    "set.ui.signOutAllF": "サインアウトできませんでした",
    "set.ui.signOutAllDone": "すべてからサインアウトしました",
    "set.ui.devicesSignedIn":
      "デバイスの一覧はサインイン中にのみ表示されます。",
    "set.ui.asked": "{ago} に要求",
    "set.ui.appKeyAllow": "ダイアログで許可してください。",
    "set.ui.appKeyAgent": "エージェント",
    "set.ui.appKeyOrigin": "ウェブアプリ",
    "set.ui.appKeyLabel": "名前 (任意)",
    "set.ui.appKeyMake": "キーを作成",
    "set.ui.appKeyNoOrigin": "まず上のリストにウェブアプリを追加してください。",
    "set.ui.hub.waiting": "Hub でこのインストールの承認を待っています…",
    "set.ui.hub.notConnectedLine":
      "未接続です。Hub のアドレスを入力して、接続を押してください。",
    "set.ui.yourProjects": "あなたのプロジェクト",
    "set.ui.rot.noOverride": "上書きなし",
    "set.ui.hub.docs": "Hub について読む",
    "set.ui.hub.force": "ここで削除する",
    "set.ui.hub.notDisconnected": "切断されていません",
    "set.ui.appKeyNone": "アプリキーはまだありません。",
    "set.ui.appKeyUsed": "最終使用 {when}",
    "set.ui.appKeyUnused": "未使用",
    "set.ui.appKeyRevoked": "取り消し済み {when}",
    "set.ui.appKeyRevoke": "取り消す",
    "set.ui.runnerNone": "ランナーのトークンはまだありません。",
    "set.ui.boxName": "名前",
    "set.ui.boxSsh": "ssh (login@host)",
    "set.ui.boxPort": "ssh ポート",
    "set.ui.boxKey": "ssh 鍵ファイル",
    "set.ui.boxPw": "Playwright のアドレス (ws://)",
    "set.ui.boxSlots": "ブラウザスロット",
    "set.ui.boxHold": "保留ファイル (マシン上)",
    "set.ui.boxScale": "時間の倍率",
    "set.ui.boxSave": "マシンを保存",
    "set.ui.boxMem": "残しておく空きメモリ (MB)",
    "set.ui.boxPwv": "マシン上の Playwright のバージョン",
    "set.ui.boxPwsEx": "1.61=ws://box:3931, 1.63=ws://box:3932",
    "set.ui.boxPws":
      "または バージョン別の Playwright (1.61=ws://…, 1.63=ws://…)",
    "set.ui.boxNone":
      "テストマシンはありません。ブラウザ実行はこのマシンだけを使います。",
    "set.ui.boxSlotsN": "ブラウザスロット {n} 個",
    "set.ui.boxHoldIs": "保留ファイル {path}",
    "set.ui.boxScaleIs": "時間 ×{n}",
    "set.ui.boxRemove": "削除",
    "set.ui.boxWindow": "時間帯 (このマシンの時刻)",
    "set.ui.boxRecheck": "再確認まで (秒)",
    "set.ui.boxOn": "オン",
    "set.ui.boxWindowIs": "{window} (このマシンの時刻)",
    "set.ui.boxIsOff": "オフ",
    "set.ui.boxTurnOn": "オンにする",
    "set.ui.boxTurnOff": "オフにする",
    "set.ui.reRepo": "リポジトリ (owner/name)",
    "set.ui.reBox": "テストマシン",
    "set.ui.reLabels": "ランナーのラベル (カンマ区切り)",
    "set.ui.reVar": "振り分けの変数",
    "set.ui.reSlots": "同時に",
    "set.ui.reHeavy": "マシンの重いスロットを取る",
    "set.ui.reOwner": "責任者",
    "set.ui.reSave": "エントリを保存",
    "set.ui.reNone":
      "ランナーのエントリはありません。CI ジョブはホスト型ランナーを使います。",
    "set.ui.reNoBox": "先に「テストマシン」でマシンを設定してください。",
    "set.ui.reHeavyIs": "重い",
    "set.ui.reLightIs": "軽い",
    "set.ui.reSlotsN": "同時に {n} 個",
    "set.ui.reVarIs": "変数 {v}",
    "set.ui.reOwnerIs": "責任者 {who}",
    "set.ui.appKeyOnce":
      "このキーを今すぐウェブアプリのバックエンドにコピーしてください。もう表示されません。",
    "set.ui.appKeyNew": "新しいアプリキー",
    "set.ui.copy": "コピー",
    "set.ui.saveOrigins": "リストを保存",
    "set.ui.approve": "承認",
    "set.ui.deny": "拒否",
    "set.ui.codeLabel": "画面のコード",
    "set.ui.fromLogin": "{time} に実行した web login から",
    "set.ui.noWaiting":
      "承認待ちのコンピューターはありません。別のコンピューターのサインアウト中のページにはコードが表示され、承認できるようここに表示されます。",
    "set.ui.waitingSignedIn":
      "承認待ちのデバイスは、サインイン中かこのマシン上でのみ表示されます。",
    "set.ui.testInstallYes": "これはテスト用インストールです。",
    "set.ui.testInstallNo":
      "テスト用インストールではありません。ここではライブチェックはサインインできません。テスト用インストールは、人がディストリビューションの設定で手作業で印付けします (web.test_install: true)。",
    "set.ui.testPersonReady": "テスト用の人物は設定済みです。",
    "set.ui.testPersonMissing": "テスト用の人物はまだ設定されていません。",
    "set.ui.testInstallsNone":
      "テスト用の人物を待っているテスト用インストールは、このコンピューターにはありません。",
    "set.ui.testInstallsOne": "{where}（テスト用インストール {id}）",
    "set.ui.testInstallsSignedIn":
      "このコンピューター上のテスト用インストールは、サインインしている本人だけが見られます。",
    "set.ui.testPersonSetUp": "テスト用の人物を設定",
    "set.ui.testInstallSignedIn":
      "テスト用インストールは、サインイン中かこのマシン上でのみ読み取れます。",
    "set.ui.noPairHost":
      "__DEN_TITLE__ に向かうエッジのホスト名がないため、別のデバイスが開けるアドレスがありません。設定の edge ブロックに追加し (VPN 名は edge.aliases)、下のボタンを押してください。エッジを起動するか、動作中のエッジに変更を適用します。{cmd}",
    "set.ui.edgeStart": "エッジを起動",
    "set.ui.edgeApply": "適用",
    "set.ui.edgeStarted": "エッジを起動しました",
    "set.ui.edgeCurrent": "エッジは最新です。何も再起動していません",
    "set.ui.edgeRecreated":
      "{why} のためエッジを作り直しました。約 {s} 秒間つながりませんでした",
    "set.ui.edgeWhy": "設定が変わった",
    "set.ui.edgeHost": "エッジのホスト名",
    "set.ui.pairScan":
      "別のデバイスでスキャンするか、そちらでリンクを開いてください。期限 (下記) まで一度だけ使え、そのブラウザはずっとサインインしたままになります。",
    "set.ui.expiresIn": "{s} 秒で期限切れ。",
    "set.ui.pairExpired":
      "このリンクは期限切れです。もう一度ペアリングして新しいリンクを取得してください。",
    "set.ui.pairSignedIn": "ペアリングはサインイン中にのみ使えます。",
    "set.ui.themeUnset": "{name} (未設定: Den 標準)",
    "set.ui.notSet": "未設定",
    "set.ui.isSet": "設定済み",
    "op.field": "トークン (ops_…)",
    "op.removeTitle": "1Password のトークンを削除しますか?",
    "op.removeBody":
      "今後起動するエージェントは 1Password を読めなくなります。",
    "gh.field": "トークン (ghp_… または github_pat_…)",
    "gh.err.write":
      "このマシンでトークンのファイルを書き込めませんでした。ディスクがいっぱいでないことを確認して、もう一度保存してください。",
    "gh.err.token":
      "トークンではないようです。トークン全体を 1 行で貼り付けてください。",
    "gh.err.person":
      "変更できるのは人だけです。ご自身のブラウザーで設定を開いてください。",
    "gh.err.other": "Den が動いていることを確認して、もう一度お試しください。",
    "gh.removeTitle": "GitHub のトークンを削除しますか?",
    "gh.removeBody":
      "今後起動するエージェントは、再びあなたとして GitHub で動きます。",
    "set.ui.terminalTag": "ターミナル",
    "set.ui.notFound": "見つかりません",
    "set.ui.off": "オフ",
    "set.ui.on": "オン",
    "set.ui.nLines": "{n} 行",
    "set.ui.portUnset": "未設定: ディストリビューションの値を使用",
    "set.ui.signedIn": "サインイン済み",
    "set.ui.signOut": "サインアウト",
    "set.ui.notSignedIn": "サインインしていません",
    "set.ui.signIn": "サインイン",
    "set.ui.savedIn": "{vault} に保存済み",
    "set.ui.theVault": "保管庫",
    "set.ui.savedMemory": "Den が再起動するまでメモリーに保持",
    "set.ui.notSaved": "未保存",
    "set.ui.forget": "保存を削除",
    "set.ui.none": "なし",
    "set.ui.portDefault": "未設定 ({port})",
    "set.ui.envsAll": "未設定: すべて",
    "set.ui.rot.auto": "自動",
    "set.ui.rot.ask": "たずねる",
    "set.ui.rot.relaunch": "再起動",
    "set.ui.rot.keep": "続ける",
    "set.ui.rot.org": "組織の設定: {v}", // words-ok: the en string's own word, translated
    "set.ui.rot.default": "既定: {v}",
    "set.ui.rot.install": "このインストール",
    "set.ui.rot.inherit": "継承 ({v})",
    "set.ui.rot.thScope": "スコープ",
    "set.ui.rot.thFor": "対象",
    "set.ui.rot.gone": "{name} (削除済み)",
    "set.ui.rot.thSetting": "設定",
    "set.ui.rot.thValue": "値",
    "set.ui.rot.remove": "削除",
    "set.ui.rot.clear": "クリア",
    "set.ui.save": "保存",
    "set.ui.rot.caption": "上書き設定 (最も具体的なものが優先)",
    "set.ui.rot.thActions": "操作",
    "set.ui.rot.none":
      "上書き設定はありません。すべてのエージェントがこのインストールの値を使います。",
    "set.ui.rot.findAgent": "入力してエージェントを検索",
    "set.ui.rot.findPersona": "入力してペルソナを検索",
    "set.ui.rot.findProject": "入力してプロジェクトを検索",
    "set.ui.rot.findService": "入力してサービスを検索",
    "set.ui.rot.never": "しない",
    "set.ui.rot.add": "上書き設定を追加",
    "set.ui.hub.badConfig": "user.yml の hub が無効です",
    "setc.hub": "Hub",
    "setc.hub.d":
      "Den Hub は、会社のドキュメント、モック、コメント、承認が集まる場所です。このインストールを接続すると、すべてのエージェントがそこで検索・公開でき、自分の作業へのコメントや決定を受け取ります。",
    "set.ui.hub.addrNotUrl":
      "Web アドレスではありません。https:// で始めてください",
    "set.ui.hub.addrHttps":
      "Hub のアドレスは https:// で始めてください(http:// はこのマシンのみ)。",
    "set.ui.hub.save": "保存",
    "set.ui.hub.clear": "クリア",
    "set.ui.hub.saveNote":
      "保存すると設定に記録し、Den を再起動します。クリアすると切断され、エージェントは次の再起動で Hub のツールを失います。",
    "set.ui.hub.empty":
      "まだ Hub がありません。会社の Hub のアドレスを入力して「接続」を押してください。「保存」はアドレスを記録するだけです。",
    "set.ui.hub.saved":
      "保存しました。Den は新しい Hub のアドレスで再起動しました。",
    "set.ui.hub.cleared": "クリアしました。Den は Hub なしで再起動しました。",
    "set.ui.hub.address": "Hub のアドレス",
    "set.ui.hub.connect": "接続",
    "set.ui.hub.connectLinks":
      "接続すると、ここの各プロジェクトにおすすめの Hub プロジェクトが表示されます。確認してから「接続してすべてリンク」を押してください。",
    "set.ui.hub.connectNote":
      "「接続」を押すと Hub が開きます。そこでサインインしてこのインストールを承認すると、接続された状態でここに戻ります。トークンはこのインストールのシークレットストアに保存され、表示されることはありません。",
    "set.ui.hub.teams": "{host} の共有 Hub。",
    "set.ui.hub.ent":
      "あなた専用の独立したランタイムを、あなた自身のドメイン、または {domain} 上の専用サブドメインで。",
    "set.ui.hub.talk": "お問い合わせ",
    "set.ui.hub.connected": "接続済み",
    "set.ui.hub.rejected": "トークンが受け付けられません",
    "set.ui.hub.forbidden": "許可されていません",
    "set.ui.hub.unreachable": "Hub に接続できません",
    "set.ui.hub.notConnected": "未接続",
    "set.ui.hub.status": "状態",
    "set.ui.hub.company": "会社",
    "set.ui.hub.role": "ロール",
    "set.ui.hub.signedInAs": "サインイン済み",
    "set.ui.hub.thisInstall": "このインストール",
    "set.ui.hub.whyRejected":
      "Hub はこのインストールのトークンを受け付けなくなりました (取り消されたか期限切れ)。「再接続」でもう一度サインインします。",
    "set.ui.hub.whyForbidden":
      "Hub でのあなたのロールでは、インストールを接続できなくなりました。Hub の管理者にロールの変更を依頼してから、再接続してください。",
    "set.ui.hub.noAnswer": "Hub が応答しませんでした。",
    "set.ui.hub.tools": "エージェントが確認なしで Hub のツールを使う",
    "set.ui.hub.toolsOn":
      "エージェントは確認なしで Hub に公開やコメントができます。書き込みはバージョン管理され、このインストールのチーム内にとどまります。", // words-ok: the en string's own word, translated
    "set.ui.hub.toolsOff":
      "エージェントは Hub のツールを使うたびに確認します。",
    "set.ui.hub.disconnect": "切断",
    "set.ui.hub.disconnectWarn":
      "Hub 上のこの Den の Hub キーを取り消します。もう一度接続するまで、エージェントは Hub を使えません。",
    "set.ui.cancel": "キャンセル",
    "set.ui.rot.fixConfig":
      "先に設定を直してください。組織の交代設定は設定から読み込まれます。", // words-ok: the en string's own word, translated
    "set.ui.rot.loadFailed": "交代の設定を読み込めませんでした。",
    "set.ui.rot.pickPW": "ペルソナとプロジェクトを選んでください。",
    "set.ui.countNone": "一致する設定はありません",
    "set.ui.count": "{n} 件の設定が一致",
    "set.ui.scopeDist": "ディストリビューション · 読み取り専用",
    "set.ui.scopeWs": "プロジェクト設定 · {ws}",
    "set.ui.scopeWsNone": "プロジェクト設定",
    "set.ui.scopeUser": "ユーザー", // words-ok: the en string's own word, translated
    "set.ui.noMatch": "「{q}」に一致する設定はありません。",
    "set.ui.clearSearch": "検索をクリア",
    "set.ui.project": "プロジェクト",
    "set.ui.pickProject":
      "「すべてのアクティブ」を表示中です。これらの設定を適用するプロジェクトを選んでください。",
    "set.ui.noActive": "アクティブなプロジェクトはありません。",
    "set.ui.swatches": "テーマの色",
    "set.ui.inherit": "既定 (継承)",
    "set.ui.moveUp": "{name} を上へ移動",
    "set.ui.moveDown": "{name} を下へ移動",
    "set.ui.unpinX": "{name} のピン留めを外す",
    "set.ui.noPins": "ピン留めはありません",
    "set.ui.setByIn": "ディストリビューションが {file} で設定しています。",
    "set.ui.setBy": "ディストリビューションが設定で指定しています。",
    "set.ui.whoSignedIn": "Den にサインインした人",
    "set.ui.showX": "{name} を表示",
    "set.ui.hideX": "{name} を隠す",
    "set.ui.show": "表示",
    "set.ui.hide": "非表示",
    "set.ui.noProject": "プロジェクトなし",
    "set.ui.default": "既定",
    "set.ui.saved": "✓ 保存しました",
    "set.ui.saveFailed": "✗ 保存に失敗しました",
    "set.ui.rowFailed":
      "この設定を読み込めませんでした。設定を閉じて、もう一度開くと再試行します。",
    "set.ui.loadFailed": "設定を読み込めませんでした。",
    "set.ui.reload": "再読み込みしてもう一度お試しください。",
    "set.ui.matching": "{n} 件が一致",
    "set.ui.from": "{from} から",
    "set.ui.sub":
      "__DEN_TITLE__ の個人設定に保存され、すべてのページで記憶されます",
    "set.ui.search": "設定を検索",
    "set.ui.slashTip": "/ キーで検索",
    "set.ui.cats": "設定のカテゴリー",
    "set.ui.rot.scope.agent": "エージェント",
    "set.ui.rot.scope.persona-workspace": "プロジェクト内のペルソナ",
    "set.ui.rot.scope.persona": "ペルソナ",
    "set.ui.rot.scope.workspace": "プロジェクト",
    "set.ui.rot.scope.service": "サービス",
    "set.ui.rot.key.after_compactions": "圧縮の回数",
    "set.ui.rot.key.on_due": "時期が来たら",
    "set.ui.rot.key.on_pr_merged": "PR のマージ時",
    "set.ui.rot.key.after_context_tokens": "コンテキストの上限サイズ",
    "set.ui.rot.key.daily_hour": "毎日の交代時刻",
    "set.ui.rot.key.relaunch_gap_minutes": "自動再起動の最小間隔（分）",
    "set.ui.rot.pick.agent": "エージェントを選んでください。",
    "set.ui.rot.pick.persona": "ペルソナを選んでください。",
    "set.ui.rot.pick.workspace": "プロジェクトを選んでください。",
    "set.ui.rot.pick.service": "サービスを選んでください。",
    "setc.appearance": "外観",
    "setc.appearance.d": "モードを選ばない限り、システムの設定に従います。",
    "setc.editor": "エディターとターミナル",
    "setc.editor.d":
      "↗ でリポジトリを開く先と、>_ でサービスのターミナルを開く先です。",
    "setc.navigation": "ナビゲーション",
    "setc.navigation.d":
      "使わないページを隠し、並び順を選べます。ピン留めはレールの一番上に表示されます。",
    "setc.graph": "グラフ",
    "setc.graph.d":
      "グラフのレイアウトと、プロジェクトページでのプロジェクトの表示方法です。各ページのコントロールでも設定できます。",
    "setc.workspace": "一般",
    "setc.workspace.d": "このプロジェクトの名前、リンク、見た目です。",
    "setc.projects": "プロジェクト",
    "setc.projects.d":
      "あなたのプロジェクト：並び順と、それぞれの Hub へのリンクです。",
    "setc.defaults": "既定値",
    "setc.defaults.d":
      "各プロジェクトが独自に設定するまで使われる値です。プロジェクト側の設定が優先されます。",
    "setc.project-agents": "エージェント",
    "setc.project-agents.d":
      "このプロジェクトのエージェント：数、モード、許可が必要な書き込み、追加ツールです。",
    "set.ui.account": "あなたの設定",
    "set.ui.defaultIs": "既定: {value}",
    "set.ui.defaultNone": "既定: なし",
    "set.ui.ownNone": "独自に設定したプロジェクトはありません",
    "set.ui.ownOne": "1 つのプロジェクトが独自に設定",
    "set.ui.ownMany": "{n} 個のプロジェクトが独自に設定",
    "set.ui.settingsFor": "設定の対象",
    "set.level.den": "この Den",
    "set.level.projects": "すべてのプロジェクト",
    "set.level.project": "このプロジェクト",
    "setc.agents": "エージェント",
    "setc.agents.d":
      "エージェントが動くランタイムです。インストール済みのものが先に並びます。設定したパスはこのマシンだけのものです。全体か 1 つのプロジェクトに設定でき、プロジェクトの設定が優先されます。",
    "setc.access": "アクセス",
    "setc.access.d":
      "ほかのデバイスからこの Den にアクセスします。オーナーとして GitHub でサインインするか、一回限りのリンクでデバイスをペアリングします。localhost では何も求められません。",
    "setc.embed": "埋め込み",
    "setc.embed.d":
      "ほかのウェブアプリからエージェントにリンクできるようにします。リンクはエージェントのメッセージ欄に入力します。送信を押すまで何も送られません。",
    "setc.secrets": "シークレット",
    "setc.secrets.d":
      "Den がシークレットの解決に使う認証情報を、このマシンがどこから取得するかです。マシンごとの設定 (config/local/user.yml) で、表示されるのは取得元だけで、シークレットは表示されません。",
    "setc.server": "サーバー", // words-ok: the en string's own word, translated
    "setc.server.d": "このコンピューターの Den アプリ。",
    "set.server.restart.d":
      "同じポートで Web サーバーを再起動します。エージェント、サービス、デプロイは動き続け、このページはその場で再接続します。__DEN_CLI__ web restart と同じです。", // words-ok: the en string's own word, translated
    "set.appearance.mode.d":
      "「システム」はコンピューターのライト / ダーク設定に従います。",
    "set.appearance.mode.o.system": "システム",
    "set.appearance.mode.o.dark": "ダーク",
    "set.appearance.mode.o.light": "ライト",
    "set.appearance.theme.d":
      "「組織の既定」はディストリビューションのテーマに従います。テーマを名前で選ぶと、ディストリビューションがテーマを変えてもそのまま使われます。", // words-ok: the en string's own word, translated
    "set.language.d":
      "Den 自身の表示に使う言語です。名前、ログ、コマンドの出力はそのままです。変更するとページを再読み込みします。",
    "set.time_zone.d":
      "これらのページの日付と時刻はこのタイムゾーンで表示されます。保存される値は変わりません。",
    "set.appearance.org-theme.d":
      "テーマを選ぶまで全員に適用されるテーマです (brand.theme)。",
    "set.editor.d":
      "↗ をクリックすると、__DEN_TITLE__ はこのエディターでリポジトリを開きます。",
    "set.editor.open.d":
      "エージェントのペインにあるファイルパスを ⌘ クリック (Windows と Linux では Ctrl クリック) すると、ここでその行を開きます。「なし」の場合は代わりにパスをコピーします。",
    "set.editor.open.o.vscode": "VS Code",
    "set.editor.open.o.cursor": "Cursor",
    "set.editor.open.o.zed": "Zed",
    "set.editor.open.o.none": "なし",
    "set.editor_overrides.d":
      "設定ファイルで言語を指定しているリポジトリは、既定の代わりにこのエディターで開きます。",
    "set.terminal.d":
      ">_ をクリックすると、__DEN_TITLE__ はサービスのディレクトリでターミナルを開きます。",
    "set.shell.pages.d":
      "各ページの表示 / 非表示と、グループ内での並び順を設定します。",
    "set.shell.projectOrder.d":
      "ヘッダーのピッカーと「プロジェクトを管理」でのプロジェクトの並び順です。「プロジェクトを管理」で移動しない限り、表示名のA〜Z順です。あなた専用で、共有されることも Hub に送られることもありません。",
    "set.shell.pins.d":
      "レールの一番上に表示するサービスとリポジトリです。サービス、グラフ、状態の行からピン留めできます。",
    "set.shell.collapsed.d":
      "アイコンのみ表示します。レールの下部にあるボタンでも同じことができます。",
    "set.shell.dock.d":
      "実行の出力を、すべてのページの下部に表示します。オフにするとバーだけになり、実行のタブが現れて「実行」チップが点滅するので、自分で開きます。上端をドラッグすると、ウィンドウの半分までサイズを変えられます。",
    "set.graph.workspaces.d":
      "プロジェクトページのプロジェクト一覧を開いておくか、帯状に折りたたんで表を広く使うかを選びます。",
    "set.graph.workspaces.o.open": "開く",
    "set.graph.workspaces.o.collapsed": "折りたたむ",
    "set.graph.groupBy.d":
      "プロジェクトページのリポジトリ表です。1 つの一覧にするか、アプリケーション別または会社別にグループ分けします。",
    "set.graph.groupBy.o.none": "なし",
    "set.graph.groupBy.o.app": "アプリケーション",
    "set.graph.groupBy.o.org": "会社",
    "set.graph.direction.d": "グラフを上から下、または左から右に配置します。",
    "set.graph.direction.o.down": "上から下",
    "set.graph.direction.o.right": "左から右",
    "set.graph.group.d":
      "外側の枠を会社別にするか、アプリケーション別にするかです。",
    "set.graph.group.o.org": "会社別",
    "set.graph.group.o.app": "アプリケーション別",
    "set.graph.density.d":
      "詳細カードは情報が多く、コンパクトカードは画面に多く収まります。",
    "set.graph.density.o.detailed": "詳細",
    "set.graph.density.o.compact": "コンパクト",
    "set.graph.panelWidth.d":
      "グラフの詳細パネルの幅 (ピクセル、360〜760) です。",
    "set.workspace.editor.d":
      "このプロジェクトや、言語ごとの上書き設定がないそのリポジトリを開くと、あなたの既定の代わりにこのエディターを使います。",
    "set.workspace.hub.d":
      "このプロジェクトのエージェントが Hub の作業 (ドキュメント、モック、コメント) を保存する Hub プロジェクトです。Den が勝手にリンクすることはありません。Hub が同じリポジトリか同じ名前のプロジェクトを提案し、あなたが確定します。リンクしていない場合、Hub は作業を「未分類」に保存します。__DEN_CLI__ hub link -p <project>",
    "set.agents.layout.d":
      "「フォーカス」は 1 つのエージェントを、「タブ」はタブ付きで 1 つずつ、「タイル」は最大 4 つをグリッドで表示します。エージェントタブの切り替え、⌃⇧1、⌃⇧2、⌃⇧3、⌘K でも設定できます。",
    "set.agents.layout.o.focus": "フォーカス",
    "set.agents.layout.o.tabs": "タブ",
    "set.agents.layout.o.tile": "タイル",
    "set.agents.coach": "Coach",
    "set.agents.coach.d":
      "オン（既定）のとき、Coach タブはこの __DEN_TITLE__ 自身のエージェントがトークンと時間をどう使っているかを読み、レポートを書きます。このマシンの上だけで読み、どこにも何も送らず、何も変えません。オフのとき、Coach タブはオフであることを表示します。リリースの道筋の手順（マージ、dev タグ、ベッドの判定、プロモート、あなたを待つエージェント）がしばらく（変更しなければ 30 分）動かないと、貼り付ける行、代理の担当、はい／いいえの質問つきで、ベルに通知を 1 回だけ送ります。",
    "set.agents.coach_run_at": "Coach：毎日の実行時刻",
    "set.agents.coach_run_at.d":
      "Coach が 1 日 1 回、Coach ページに誰もいなくても自動で実行される現地時刻（HH:MM）。その時刻にこの __DEN_TITLE__ が止まっていた場合は、次に起動したときに実行されます。「今すぐ実行」は Coach ページにそのまま残ります。変更しなければ 06:00 です。",
    "set.agents.coach_idle_minutes": "Coach：待機とみなすまでの時間",
    "set.agents.coach_idle_minutes.d": "これより短い間隔（分）は、エージェントが作業中か考え中とみなします。新しい週から新しい値を使い、集計済みの週は集計時の値のままです。変更しなければ 10 分です。",
    "set.agents.coach_triage": "新しい報告を毎日仕分ける",
    "set.agents.coach_triage.d":
      "毎日の実行時刻に、Den エージェントが __DEN_TITLE__ から送られた新しい報告に、GitHub 上でコメントと 'triaged' ラベルを付けます。各報告のリポジトリに書き込み、エージェントが公開リポジトリに書き込める場合は公開リポジトリも含みます。報告を閉じたり編集したりはしません。",
    "set.agents.coach_counts": "Coach タブ：件数の表示",
    "set.agents.coach_counts.d":
      "合計は期間の件数を、1 日あたりは日数で割った件数を表示します。割合と平均は変わりません。Coach タブの切り替えでも変えられます。",
    "set.agents.coach_counts.o.total": "合計",
    "set.agents.coach_counts.o.per_day": "1 日あたり",
    "set.agents.helpers_shown": "エージェントの下に表示するヘルパーの最大数",
    "set.agents.helpers_shown.d":
      "残りは「すべて表示」で見られます。バッジは、動作中のヘルパーをすべて数えます。",
    "set.agents.helpers_shown.o.1": "1",
    "set.agents.helpers_shown.o.3": "3",
    "set.agents.helpers_shown.o.5": "5",
    "set.agents.helpers_shown.o.10": "10",
    "setc.alerts-server": "通知の配信",
    "setc.alerts-server.d":
      "この Den が開いているタブやデバイスに通知を届ける方法です。待つ時間、プッシュを保つ時間、受け取るタブの数を決めます。Den 全体に適用されます。",
    "setc.notifications": "通知",
    "setc.notifications.d":
      "ベルに表示し、バッジで数えるものです。あなた個人の選択です。オフにするとベルの項目もバッジも出ません。アクティビティ記録には残ります。",
    "set.notifications.waiting": "エージェントがあなたを待っている",
    "set.notifications.waiting.d":
      "エージェントがあなたを待っている、または質問をして、先に進めません。",
    "set.notifications.waiting.warn":
      "オフの間は、あなたを待っているエージェントがここにもバッジにも表示されません。",
    "set.notifications.finished": "エージェントがターンを終えた",
    "set.notifications.finished.d":
      "エージェントが止まって待機中です。既定はオフ。",
    "set.notifications.hub": "Hub での返信とコメント",
    "set.notifications.hub.d":
      "あなたが作ったものへのコメントに返信がありました。",
    "set.notifications.pr": "プルリクエスト",
    "set.notifications.pr.d":
      "プルリクエストの確認が必要、または状態が変わりました。",
    "set.notifications.release": "リリースとチェック",
    "set.notifications.release.d": "リリースが出たか、チェックが失敗しました。",
    "set.notifications.pick": "選択が必要なプロジェクト",
    "set.notifications.pick.d":
      "Den がどの Hub プロジェクトが合うか判断できません。",
    "set.notifications.shared": "あなたに共有",
    "set.notifications.shared.d":
      "エージェントがあなたに文書またはモックを共有しました。",
    "set.notifications.dialog_minutes": "ダイアログで停止とみなすまでの分数",
    "set.notifications.dialog_minutes.d":
      "ターミナルに答えられない選択肢が出たまま、この時間ターンがないエージェントをベルに表示します。",
    "set.notifications.fold_days": "次より古い項目をたたむ",
    "set.notifications.fold_days.d":
      "古い項目は「N日より古い通知」に移ります。何も削除されません。",
    "set.notifications.fold_days.o.3": "3日",
    "set.notifications.fold_days.o.7": "7日",
    "set.notifications.fold_days.o.14": "14日",
    "set.notifications.fold_days.o.30": "30日",
    "set.notifications.phone": "このデバイスへのプッシュ通知",
    "set.notifications.phone.d":
      "スマートフォンで __DEN_TITLE__ を開き、そこでこれをオンにしてください。エージェントがあなたを必要とすると、__DEN_TITLE__ を閉じていてもスマートフォンに表示されます。このデバイスでは、タブをすべて閉じていても届きます。デバイスごとにオンにします。",
    "set.notifications.phone.none":
      "このブラウザーはプッシュを受け取れません。iPhone では、__DEN_TITLE__ をホーム画面に追加し（共有から「ホーム画面に追加」）、そこから開いてください。",
    "set.notifications.phone.failed":
      "ここではプッシュをオンにできませんでした。",
    "set.notifications.push_devices": "プッシュを受け取るデバイス",
    "set.notifications.push_devices.d":
      "プッシュをオンにした各デバイスです。テスト通知を送って、スマートフォンに届くか確かめてください。デバイスごとに、プッシュサービスが受け取ったかが表示されます。使わなくなったデバイスは削除できます。",
    "set.notifications.devices.none":
      "プッシュを受け取るデバイスはまだありません。スマートフォンで __DEN_TITLE__ を開き（「アクセス」の「デバイスをペアリング」でサインインできます）、そこで「このデバイスへのプッシュ通知」をオンにしてください。",
    "set.notifications.devices.this": "（このデバイス）",
    "set.notifications.devices.added": "追加: {t}",
    "set.notifications.devices.forget": "削除",
    "set.notifications.devices.test": "テスト通知を送る",
    "set.notifications.test.reached":
      "送信済み: プッシュサービスが受け取りました。",
    "set.notifications.test.gone":
      "なし: このデバイスはもうプッシュを受け取らないため、削除しました。",
    "set.notifications.test.refused":
      "送信できませんでした: プッシュサービスの応答は {status} でした。",
    "set.notifications.test.noAnswer":
      "送信できませんでした: プッシュサービスから時間内に応答がありませんでした（プッシュの待ち時間）。",
    "set.notifications.svc.apple": "Apple のプッシュ",
    "set.notifications.svc.google": "Google のプッシュ",
    "set.notifications.svc.mozilla": "Firefox のプッシュ",
    "set.notifications.svc.microsoft": "Microsoft のプッシュ",
    "set.notifications.svc.other": "その他のプッシュサービス",
    "set.notifications.quiet_from": "通知を止める時間の開始",
    "set.notifications.quiet_from.d":
      "この時刻から終了時刻まで、ベル以外の通知を出しません。ベルにはすべて残ります。あなたのタイムゾーンで。",
    "set.notifications.quiet_to": "通知を止める時間の終了",
    "set.notifications.quiet_to.d":
      "この時刻から、ベル以外の通知が再び出ます。",
    "set.notifications.quiet.off": "オフ",
    "set.notifications.quiet.half": "開始と終了の両方を選んでください。",
    "set.notifications.push_timeout": "プッシュの待ち時間",
    "set.notifications.push_timeout.d":
      "__DEN_TITLE__ がプッシュサービスに 1 件の通知を受け取ってもらうまで待つ時間です。これを過ぎるとその通知は見送り、次の通知で再び試します。__DEN_CLI__ config alerts.push_timeout_seconds=30",
    "set.notifications.push_ttl": "プッシュの保持時間",
    "set.notifications.push_ttl.d":
      "電源が切れているかオフラインの端末向けに、プッシュサービスが通知を保持する時間 (秒) です。86400 で 1 日です。0 にすると、端末がいまオンでなければ破棄されます。__DEN_CLI__ config alerts.push_ttl_seconds=86400",
    "set.notifications.tab_first": "開いているタブを優先",
    "set.notifications.tab_first.d":
      "プッシュも受け取る端末で __DEN_TITLE__ のタブが開いていて前面にあるときは、タブが通知を表示し、その端末へのプッシュは送りません。この秒数のうちにタブが表示しなければ、プッシュを送ります。__DEN_CLI__ config alerts.tab_first_seconds=3",
    "set.notifications.max_streams": "通知を受け取る開いたタブ",
    "set.notifications.max_streams.d":
      "通知を同時に受け取れる、開いている __DEN_TITLE__ のタブの数です。これを超えると、最も古いタブは再読み込みするまで通知を受け取りません。__DEN_CLI__ config alerts.max_streams=20",
    "set.notifications.desktop": "デスクトップ通知",
    "set.notifications.desktop.d":
      "エージェントがあなたを必要とするとき（許可、質問、「許可」の確認）、__DEN_TITLE__ が裏にあってもこのブラウザーが通知を表示します。クリックするとそのエージェントが開きます。ブラウザーが一度だけ確認します。",
    "set.notifications.desktop.denied":
      "このブラウザーはこのページの通知をブロックしています。サイトの設定で許可してから、これをオンにしてください。",
    "set.notifications.desktop.none":
      "このブラウザーではここで通知を表示できません。iPhone では、先に __DEN_TITLE__ をホーム画面に追加し、そこから開いてください。ベルとタブのカウントはそのまま使えます。",
    "set.notifications.desktop.blocked":
      "このブラウザーはこのページの通知をブロックしています。サイトの設定で許可してから、これをオンにしてください。ベルとタブのカウントはそのまま使えます。",
    "set.notifications.alert_finished": "エージェントが終わったときも知らせる",
    "set.notifications.alert_finished.d":
      "エージェントがターンを終え、あなたがそれを見ていないときに通知します。既定はオフです。ミュートしたエージェントは通知しません。",
    "set.notifications.alert_sound": "サウンド",
    "set.notifications.alert_sound.d":
      "デスクトップ通知ごとに短い音を鳴らします。「あなたが必要」用と、より控えめな「終わりました」用の 2 つです。__DEN_TITLE__ のタブが開いているときだけ鳴ります。閉じたタブやスマートフォンは、それぞれの通知音を使います。",
    "set.notifications.alert_sound.needs": "▶ あなたが必要",
    "set.notifications.alert_sound.try": "試しに鳴らす",
    "set.notifications.devices.check": "届くか確認",
    "set.notifications.test.unknown":
      "送信できませんでした: {service} はこのデバイスをもう認識していません ({status})。スマートフォンでプッシュをオフにしてからオンに戻すか、このデバイスを削除してください。",
    "set.notifications.alert_sound.finished": "▶ 終わりました",
    "set.notifications.tab_count": "タブのカウント",
    "set.notifications.tab_count.d":
      "あなたを必要としているエージェントの数を、タブのタイトルとアイコンに表示します（ベルの件数ではありません）。0 のときは何も表示しません。",
    "hp.showAll": "すべて表示 ({n})",
    "set.agents.runtimes.d":
      "各ランタイムの状態とバージョン、使用中のパスとその出どころです。「パスを設定…」は先にバージョンコマンドを実行し、そのランタイムではないパスを拒否します。",
    "set.agents.rotation.d":
      "エージェントの会話がこの回数だけ圧縮されると (またはプルリクエストがマージされると)、Den は引き継ぎからエージェントを再開始します。新しい会話で、名前、ペルソナ、プロジェクト、フォルダーは同じです。「自動」は待機中のエージェントに引き継ぎを書かせてから自動で再起動し、「たずねる」はエージェントにボタンを表示し、「オフ」は何もしません。上書き設定はこのインストールの値より優先されます: エージェント、プロジェクト内のペルソナ、ペルソナ、プロジェクト、サービスの順です。常駐エージェントは、コンテキストが上限サイズを超えたとき、または毎日の交代時刻にも交代します。__DEN_CLI__ agents rotate",
    "set.agents.hub.d":
      "このインストールを会社の Hub に接続します。Hub でサインインして承認してください。すると各エージェントが Hub のツールを使えるようになります: Hub の検索、ドキュメントやモックの公開。会社はこのインストールのトークンから、Hub のプロジェクトはプロジェクト設定 › Hub プロジェクトから決まります。",
    "set.agents.hub_github.d":
      "会社の GitHub リポジトリのうち Den Hub が読めるものの数を Hub にその場で問い合わせて表示します。アクセスを許可したりリポジトリを変更したりする GitHub のリンクもあります。",
    "set.agents.personas.d":
      "エージェントを始めるときの設定です。組み込みのものは Den に、ディストリビューションのものはディストリビューションに含まれ、あなたのものはこのマシンにあります。表示 / 編集、複製、+ 新しいペルソナ。編集や削除ができるのは自分のものだけです。",
    "set.cli.local_dev.d":
      "オフにすると、プロジェクトとプロジェクトの API を非表示にします。__DEN_CLI__ config local_dev=false",
    "set.agents.keep_running.d":
      "オン（新しいインストールでは既定）: __DEN_TITLE__ は LaunchDaemon として動き、ログアウト後もエージェントが動き続けます。そこではエージェントはログインキーチェーンではなく、シークレットストアの長期トークンでサインインします。トークンはエージェントの CLI にサインインすると作られ、下の「サインイン用トークン」に貼り付けます。オフ: ログアウトでエージェントは止まります。__DEN_CLI__ config agents.keep_running_after_logout=true のあと __DEN_CLI__ service install",
    "set.cli.cli_tabs.d":
      "up と restart で既定でターミナルのタブを開くかどうかです。__DEN_CLI__ config cli_tabs=true",
    "set.cli.log_window_lines.d":
      "ログ欄に読み込んでおく行数です。全履歴の検索には影響しません。__DEN_CLI__ config log_window_lines=50000",
    "set.cli.web_port.d":
      "config/local/user.yml の web.port はディストリビューションの値より優先されます。次に Web サーバーが起動したときに適用されます。共有 edge がリースを持つ間は、リースがポートを決めます。", // words-ok: the en string's own word, translated
    "set.cli.signin.d":
      "どのブラウザーも、このマシンでも一度サインインすると、サインインが続きます。ここでは、このマシンから Den を開くと一度きりのサインインリンクが使えます。サインインしていないブラウザーは閲覧だけでき、変更はできません。ほかのマシンからは、GitHub でサインインするか、一度きりのリンクを使います。設定 › アクセス に、サインイン済みのブラウザーが一覧で表示されます。",
    "set.cli.sudo.d":
      "Den が実行するコマンドに sudo が必要なときだけ使い、そのときだけ尋ねます。サインインではないので、ほかには必要ありません。",
    "set.cli.op_token.d":
      "エージェントが起動時に受け取り、シークレットを読むための 1Password のトークン (ops_ で始まります) です。このマシンの、あなただけが読めるファイルに保存します。表示されることはありません。",
    "set.cli.github_token.d":
      "エージェントが起動時に受け取る GitHub のトークンです。エージェントの GitHub の操作は、あなたではなくトークンの持ち主として実行されます。このマシンの、あなただけが読めるファイルに保存します。表示されることはありません。",
    "set.access.owner.d":
      "この Den が属する GitHub アカウントです。リンクすると ID だけが保存され (トークンは破棄されます)、以後そのアカウントはどのデバイスからでもサインインできます。__DEN_CLI__ web owner link でもコマンドラインから同じことができます。", // words-ok: the en string's own word, translated
    "set.access.devices.d":
      "この Den にサインインしているブラウザです。「取り消す」ですぐにサインアウトさせます。__DEN_CLI__ web logout --all ですべてサインアウトさせます。",
    "set.access.waiting.d":
      "サインアウト中のページにコードが表示されているコンピューターです。そのコンピューターの画面のコードを入力して承認すると、そのページは自動でサインインします。リクエストの有効期限は 10 分です。__DEN_CLI__ web approve --list で一覧できます。",
    "set.embed.url_max.d":
      "エージェントへのリンクがメッセージ欄に渡せるウェブアドレスの最大長です。これより長いと、その旨を示すページが開きます。",
    "set.embed.app_keys.d":
      "このコンピューター上のウェブアプリ自身のバックエンド用のキーです: その人のメッセージを 1 つのエージェントに渡し (エージェントのターンの後に入力されます)、そのエージェントの状態を読めます。それ以外は何もできません。キーは一つずつ許可し、一度だけ表示され、ここで取り消せます。",
    "set.embed.app_key_audit.d":
      "アプリキーによる状態の読み取りは、この秒数ごとに 1 行として回数とともにアクティビティ記録に残ります。頻繁に確認するウェブアプリで記録があふれません。",
    "set.embed.origins.d":
      "各ウェブアプリのアドレスを正確に、1 行に 1 つずつ: https://app.example.com。これらだけが自分のページの中にエージェントのパネルを表示でき、それもあなたが許可した後だけです。ほかのサイトは、この Den のどのページも自分のページの中に表示できません。",
    "set.embed.key_minutes.d":
      "埋め込まれたエージェントのパネルが、もう一度許可を求めるまでに送信できる時間です。",
    "set.embed.context_max_kb.d":
      "ほかのウェブアプリがエージェントと共有できるページの最大サイズです。これより大きいと拒否され、パネルに理由が表示されます。",
    "set.access.machine_name.d":
      "サインアウト中のページでのこのマシンの呼び名 (「<name> で動作」) です。ほかのコンピューターの人がどこでコマンドを実行すればよいかわかります。空欄の場合は短いホスト名を使います。",
    "set.agents.git_name.d":
      "Den 自身が作るコミットとエージェントのコミットの名前。空: リポジトリまたは個人の git の名前のままです。",
    "set.agents.git_email.d":
      "Den 自身が作るコミットとエージェントのコミットのメール。空: リポジトリまたは個人の git のメールのままで、エージェントの鍵で署名されます。",
    "set.access.pair.d":
      "GitHub を使わない場合やオフラインの場合: エッジのホスト名 1 つに対する一回限りのリンクと QR コードです (__DEN_CLI__ web login --host <name>)。",
    "set.access.test_installs_here.d":
      "起動元が知らせている、テスト用の人物を待っているこのコンピューター上のテスト用インストール。「テスト用の人物を設定」で、どのブラウザーからでも、あなた自身の許可でここから設定します。",
    "set.access.test_install.d":
      "このインストールがテスト用として印付けされているかどうかです。設定した人が手作業で付けます。その場合に限り、ライブチェックはテスト用の人物としてサインインできます (あなたでも、エージェントでもありません)。ブラウザーのこの画面で「テスト用の人物を設定」を押して一度作成します。",
    "set.distribution.brand.d":
      "brand.name: ページ、CLI のバナー、ヘルプに表示される名前です。",
    "set.distribution.github_org.d":
      "github_org: Den がリポジトリをクローンし一覧表示する組織です。", // words-ok: the en string's own word, translated
    "set.distribution.hub_github.d":
      "会社の GitHub リポジトリのうち Den Hub が読めるものの数を、Hub にその場で問い合わせて表示します。Den Hub は会社の GitHub App のインストールを通じてのみリポジトリを読みます。ボタンを押すと GitHub が開き、App のインストールやリポジトリの変更ができます。戻ってくると、Den はプロジェクトを再び Hub に送り、リポジトリは自動でリンクされます。",
    "set.distribution.orgs.d":
      "orgs: リポジトリが属する GitHub の組織の表示名です。", // words-ok: the en string's own word, translated
    "set.distribution.web_port.d":
      "web.port: Web UI が待ち受けるポートです。あなたの設定で上書きできます。",
    "set.distribution.environments.d":
      "environments: 環境メニューに表示される環境です。",
    "set.distribution.domain.d":
      "edge.domain: サービスは https://<service>.<domain> で提供されます。",
    "set.workspace.name.d":
      "Den がこのプロジェクトをヘッダー、一覧、ページで表示する名前です。Hub のプロジェクトにリンクしている場合は Hub の名前です。スラッグは変わりません。",
    "set.ui.rt.toolsComing": "Den ツール: 対応予定",
    "set.ui.rt.installed": "インストール済み",
    "set.ui.rt.notInstalled": "未インストール",
    "set.ui.rt.src.workspace": "プロジェクト",
    "set.ui.rt.src.setting": "全体",
    "set.ui.rt.src.login-shell": "検出 · ログインシェル",
    "set.ui.rt.src.PATH": "検出 · PATH",
    "set.ui.rt.src.well-known": "検出 · インストール先",
    "set.ui.rt.src.interactive-shell": "検出 · 対話シェル",
    "set.ui.rt.setPath": "パスを設定…",
    "set.ui.rt.quarantined": "隔離済み、実行していません",
    "set.ui.rt.alsoFound": "ほかに見つかったもの:",
    "set.ui.rt.versionUnknown": "バージョン不明",
    "set.ui.rt.useThis": "これを使う",
    "set.ui.rt.useThisFor": "{name} に {path} を使う",
    "set.ui.rt.clear": "解除",
    "set.ui.rt.pathToIn": "{ws} での {name} のパス",
    "set.ui.rt.pathToAll": "{name} のパス (すべてのプロジェクト)",
    "set.ui.rt.save": "保存",
    "set.ui.rt.cancel": "キャンセル",
    "set.ui.rt.pathsFor": "パスの対象",
    "set.ui.rt.everyProject": "すべてのプロジェクト (user.yml)",
    "set.ui.rt.fixConfig":
      "先に設定を直してください。ランタイムは設定から読み込まれます。",
    "set.ui.rt.noLoad": "ランタイムを読み込めませんでした。",
    "edge.reading": "エッジを読み込み中…",
    "edge.tls.implicit":
      "暗黙: edge.tls は未設定です（ローカル CA の mkcert、非推奨）",
    "edge.tls.legacy": "旧キー（caroot / issue_cert）から変換",
    "edge.tls.set": "edge.tls で設定",
    "edge.cert.files": "取り込んだ証明書が対象とすべき名前",
    "edge.cert.names": "証明書の名前",
    "edge.cert.planned": "証明書の名前（予定）",
    "edge.none": "エッジは設定されていません。",
    "edge.ports.httpOnly": ":{http}（http のみ）",
    "edge.ports.none": "未公開",
    "edge.trust.fronted": "不要: 前段にプロキシあり",
    "edge.trust.unknown": "不明",
    "edge.trust.yes": "信頼済み",
    "edge.trust.no": "未信頼",
    "edge.k.container": "コンテナ",
    "edge.k.ports": "ポート",
    "edge.k.trust": "CA の信頼",
    "edge.k.cert": "証明書",
    "edge.up": "稼働中",
    "edge.down": "停止中",
    "edge.network": "ネットワーク",
    "edge.trust.httpOnly": "http のみ: CA なし",
    "edge.trust.proxy": "前段のプロキシがブラウザの信頼を担います",
    "edge.trust.noCa": "CA 未設定",
    "edge.cert.issued": "発行済み",
    "edge.cert.notIssued": "未発行",
    "edge.cert.httpOnly": "http のみ: 証明書なし",
    "edge.cert.fromFiles": "取り込んだ設定から",
    "edge.cert.n": "{n} 個の名前",
    "edge.src.included": "取り込んだ動的ファイル",
    "edge.src.stack": "stack up が書き出し",
    "edge.routes": "ルート",
    "edge.col.name": "名前",
    "edge.col.upstream": "転送先",
    "edge.col.source": "ソース",
    "edge.routes.none": "ルートはありません。",
    "edge.notRead": "読み込めません（{error}）",
    "edge.routes.note":
      "Den 自身のルート、次に取り込んだ動的ファイル（edge include）のルーター（それぞれのファイル付き）、最後に stack が書き出したルーター（stack）。",
    "edge.domains": "ドメイン",
    "edge.cert.none": "なし: 証明書は取り込んだ設定にあります。",
    "edge.notConfigured": "未設定",
    "edge.unreachable": "接続できません",
    "edgeAddr.busy.checkW": "__DEN_TITLE__ のアドレスを確認しています…",
    "edgeAddr.busy.checkS": "確認しました",
    "edgeAddr.busy.checkF": "確認が終わりませんでした。",
    "edgeAddr.busy.takeW":
      "__DEN_TITLE__ のプロキシのためにポートを引き継いでいます…",
    "edgeAddr.busy.takeS": "__DEN_TITLE__ のプロキシを起動しました",
    "edgeAddr.busy.takeF": "__DEN_TITLE__ のプロキシは起動しませんでした。",
    "edgeAddr.banner.title": "今は __DEN_TITLE__ は {address} にあります。",
    "edgeAddr.banner.held":
      "ポート {port} は {owner}（{name}）が使っているため、{host} は {owner} に届きます。",
    "edgeAddr.banner.heldBare":
      "ポート {port} は {owner} が使っているため、{host} は {owner} に届きます。",
    "edgeAddr.banner.unknown":
      "ポート {port} は __DEN_TITLE__ が特定できない何かが使っているため、{host} はそこに届きます。",
    "edgeAddr.banner.none": "まだ届きません: {host} では何も応答していません。",
    "edgeAddr.banner.fix": "Edge で直す",
    "edgeAddr.banner.dismiss": "閉じる",
    "edgeAddr.card.title":
      "__DEN_TITLE__ のプロキシは動いていません: ポート {port} は使用中です",
    "edgeAddr.card.titleNone": "__DEN_TITLE__ のアドレスはまだ応答しません",
    "edgeAddr.card.held":
      "{owner}、{kind} {name} が使っています（__DEN_TITLE__ ではありません）。代わりに __DEN_TITLE__ は {address} で動いています。確認 {time}。",
    "edgeAddr.card.heldBare":
      "{owner} が使っています（__DEN_TITLE__ ではありません）。代わりに __DEN_TITLE__ は {address} で動いています。確認 {time}。",
    "edgeAddr.card.unknown":
      "__DEN_TITLE__ が特定できない何かが使っています。代わりに __DEN_TITLE__ は {address} で動いています。確認 {time}。",
    "edgeAddr.card.none":
      "まだ届きません: {wanted} では何も応答していません。代わりに __DEN_TITLE__ は {address} で動いています。確認 {time}。",
    "edgeAddr.sub.held": "停止中: ポート {port} は使用中です",
    "edgeAddr.sub.none": "まだ届きません",
    "edgeAddr.kind.container": "Docker コンテナ",
    "edgeAddr.kind.process": "プロセス",
    "edgeAddr.what": "どうしますか？",
    "edgeAddr.opt.proxy": "そのプロキシに __DEN_TITLE__ を追加",
    "edgeAddr.opt.free": "ポート {port} を空ける",
    "edgeAddr.opt.takeOver": "引き継ぐ",
    "edgeAddr.proxy.body":
      "お使いのプロキシがポート {port} を担当したまま、{host} を __DEN_TITLE__ に送ります。__DEN_TITLE__ は他のプロジェクトを何も変更しません。プロキシの設定がある場所にこれを貼り付けてください。",
    "edgeAddr.proxy.kinds": "プロキシ",
    "edgeAddr.copy": "コピー",
    "edgeAddr.copied": "コピーしました",
    "edgeAddr.proxy.after":
      "そのプロキシを再読み込みすると、__DEN_TITLE__ は {wanted} が __DEN_TITLE__ に届くことを確認し、リンクをそのアドレスに切り替えます。__DEN_TITLE__ 自身のプロキシは止めたままです（edge.publish: false、設定済み）。",
    "edgeAddr.check": "もう一度確認",
    "edgeAddr.checking": "確認中…",
    "edgeAddr.check.still": "まだです: まだ {owner} として応答しています。",
    "edgeAddr.check.stillUnknown":
      "まだです: まだ __DEN_TITLE__ ではありません。",
    "edgeAddr.check.done":
      "完了しました。__DEN_TITLE__ は今 {wanted} にあります。",
    "edgeAddr.check.failed": "確認が終わりませんでした: {error}",
    "edgeAddr.free.container":
      "Docker でコンテナ {name} を止めるか、ポート {port} から移してください。それから「もう一度確認」を押すと、__DEN_TITLE__ が自身のプロキシを起動します。",
    "edgeAddr.free.process":
      "{owner}（プロセス {name}）を止めるか、ポート {port} から移してください。それから「もう一度確認」を押すと、__DEN_TITLE__ が自身のプロキシを起動します。",
    "edgeAddr.free.unknown":
      "ポート {port} を使っているものを止めるか、そのポートから移してください。それから「もう一度確認」を押すと、__DEN_TITLE__ が自身のプロキシを起動します。",
    "edgeAddr.free.takeOver":
      "古い __DEN_TITLE__ のプロキシ（{name}）です。「引き継ぐ」でそれを止め、__DEN_TITLE__ 自身のものを起動します。",
    "edgeAddr.now": "現在",
    "edgeAddr.k.container": "コンテナ",
    "edgeAddr.k.ports": "ポート",
    "edgeAddr.k.address": "__DEN_TITLE__ のアドレス",
    "edgeAddr.k.wanted": "使いたいアドレス",
    "edgeAddr.container.notCreated": "未作成",
    "edgeAddr.port.heldBy": "{port} は {owner} が使用中",
    "edgeAddr.port.held": "{port} は使用中",
    "edgeAddr.port.free": "{port} は空き",
    "edgeAddr.checked.den": "確認済み: この __DEN_TITLE__",
    "edgeAddr.checked.notDen": "__DEN_TITLE__ ではありません",
    "edgeAddr.answers.as": "{owner} として応答",
    "edgeAddr.answers.notDen": "__DEN_TITLE__ ではありません",
    "edgeAddr.answers.nothing": "応答なし",
    "val.docker.created": "作成済み",
    "val.docker.running": "実行中",
    "val.docker.paused": "一時停止中",
    "val.docker.restarting": "再起動中",
    "val.docker.removing": "削除中",
    "val.docker.exited": "停止",
    "val.docker.dead": "停止不能（再起動できません）",
    "val.docker.absent": "見つかりません",
    "val.tls.none": "なし",
    "val.tls.files": "ファイル",
    "val.gh.success": "成功",
    "val.gh.failure": "失敗",
    "val.gh.error": "エラー",
    "val.gh.cancelled": "キャンセル",
    "val.gh.timed_out": "タイムアウト",
    "val.gh.inactive": "無効",
    "val.gh.in_progress": "実行中",
    "val.gh.queued": "待機中",
    "val.gh.pending": "保留中",
    "val.gh.waiting": "待機中",
    "val.gh.requested": "要求済み",
    "val.gh.skipped": "スキップ",
    "val.gh.action_required": "対応が必要",
    "val.gh.neutral": "中立",
    "val.gh.stale": "古い",
    "val.gh.startup_failure": "起動失敗",
    "val.perf.httpReqs": "HTTP リクエスト",
    "val.perf.iterations": "イテレーション",
    "val.perf.vus": "仮想クライアント (VU)",
    "val.perf.httpAvg": "HTTP 平均",
    "val.perf.httpP50": "HTTP p50",
    "val.perf.httpP95": "HTTP p95",
    "val.perf.httpP99": "HTTP p99",
    "val.perf.httpMax": "HTTP 最大",
    "val.perf.reqRate": "リクエスト/秒",
    "val.perf.iterRate": "イテレーション/秒",
    "val.perf.failRate": "失敗率",
    "val.h.twice": "{why}（2 回続けて）",
    "val.h.timeout": "タイムアウト",
    "val.h.noAnswer": "{s} 秒以内に応答なし",
    "val.h.dns": "名前が見つかりません (DNS)",
    "val.h.noRoute": "ルートがありません (404)",
    "val.h.fallback":
      "このサービスではありません（localhost がエラーを返しました）",
    "val.h.killed": "{signal} で停止",
    "val.h.exit": "チェック失敗（終了コード {code}）",
    "val.h.refused": "接続が拒否されました",
    "val.h.reset": "接続が切れました",
    "val.h.unreachable": "応答なし",
    "val.h.tls": "証明書が受け入れられません",
    "val.h.dockerUnknown": "Docker が応答しません",
    "val.h.noContainer": "コンテナ {name} がありません",
    "val.h.unhealthy": "{name}: ヘルスチェック失敗",
    "val.h.starting": "{name}: 起動中",
    "val.h.healthy": "{name}: 正常",
    "val.h.container": "{name}: {state}",
    "lg.why.badName": "リポジトリ名またはサービス名が無効です",
    "lg.why.notLocal": "今は local のみで、{env} はまだです",
    "lg.why.noProject": "{name} がどのプロジェクトにあるか分かりません",
    "lg.why.noSource": "{name} には実行中のコンテナもログファイルもありません",
    "lg.why.noSnapshot": "コンテナのログをコピーできませんでした",
    "env.recheck": "再チェック",
    "env.checking": "チェック中…",
    "env.note.a": "各リポジトリの",
    "env.note.b":
      "ヘルスチェックを、すべての環境で実行します。↗ でサービスを新しいタブで開きます。beta と prod はチェックのみです。",
    "env.loading": "読み込み中…",
    "env.open.title": "{what} を新しいタブで開く: {url}",
    "env.open": "{what} を新しいタブで開く",
    "env.run.title": "GitHub 上のデプロイ実行",
    "env.run": "実行",
    "env.timedOut": "{s} 秒でタイムアウト",
    "env.fetchFailed": "応答なし: 起動していますか?",
    "env.fetchFailedWhy":
      "{url} が応答しませんでした。起動しているか、このコンピューターからそのアドレスに届くかを確認してください。",
    "env.up": "稼働中",
    "env.down": "停止中",
    "env.service": "サービス",
    "env.none": "表示中のサービスにはまだ __DEN_MANIFEST_YML__ がありません。",
    "env.noCompany": "会社なし",
    "env.repoOn": "{env} の {repo}",
    "env.checkingN": "{n} 個の環境をチェック中…",
    "env.failingSoFar": "現在 {n} 件が失敗",
    "env.checked": "{time} にチェック",
    "env.failing": "{n} 件が失敗",
    "env.nothingFailing": "失敗なし",
    "lg.streams": "ストリーム",
    "lg.cols.title": "横に並べる",
    "lg.cols": "列",
    "lg.rows.title": "縦に並べる",
    "lg.rows": "行",
    "lg.search.ph": "すべてのログを検索…",
    "lg.search.title":
      "実行中の各サービスのログ履歴をすべて検索（コンテナ起動時まで）",
    "lg.search": "検索",
    "lg.empty":
      "開いているログはありません。サービスのカードか上のツールバーから開いてください。",
    "lg.ownLog": "__DEN_TITLE__ 自身のログ（ライフサイクル + リクエスト）",
    "lg.earlier": "⟰ さらに前",
    "lg.earlier.title": "以前のログ履歴を読み込む（コンテナ起動時まで）",
    "lg.filter": "絞り込み…",
    "lg.filter.clear": "絞り込みを解除",
    "lg.close": "✕ 閉じる",
    "lg.paused":
      "このビューではライブ行を一時停止中（履歴の表示中にウィンドウが満杯）",
    "lg.loading": "… 読み込み中",
    "lg.hist.unavailable": "履歴を取得できません: {reason}",
    "lg.hist.start": "コンテナ起動",
    "lg.hist.full":
      "履歴ウィンドウが満杯です（{n} 行）— log_window_lines を増やすか検索を使ってください",
    "lg.hist.failed": "履歴の取得に失敗しました: {error}",
    "lg.empty.click":
      "開いているログはありません。上のサービス名をクリックして開いてください。",
    "lg.search.pane": "検索: 「{q}」",
    "lg.search.matches": "{n} 件一致（クリックでログを開く）",
    "lg.search.matchesMore": "{n}+ 件一致（クリックでログを開く）",
    "lg.search.none": "どのサービスの履歴にも「{q}」は見つかりません",
    "lg.aws.expired": "AWS のサインインが期限切れです",
    "lg.aws.reauth": "再認証",
    "lg.aws.retry": "再試行",
    "lg.aws.failed": "ログインに失敗しました",
    "lg.aws.connErr": "接続エラー",
    "svc.loading": "サービスを読み込み中…",
    "svc.ws.none": "まだサービスはありません。",
    "svc.ws.devManaged": "開発用に管理 · {path}",
    "svc.ws.managed": "管理中 · {branch}",
    "svc.ws.remove": "削除",
    "svc.ws.selectRepo": "リポジトリを選択…",
    "svc.ws.added": "（追加済み）",
    "svc.ws.nameRequired": "名前を入力してください",
    "svc.ws.created": "✓「{name}」を作成しました",
    "svc.ws.deleted": "✓「{name}」を削除しました",
    "svc.ws.pickRepo": "リポジトリを選んでください",
    "svc.ws.addedRepo": "✓ {repo} を追加しました",
    "svc.loadingShort": "読み込み中…",
    "svc.loadFailed": "サービスを読み込めませんでした",
    "svc.none": "登録済みのサービスはありません。",
    "svc.none.how": "{cmd} でリポジトリを追加します。",
    "svc.pin": "{id} を固定",
    "svc.unpin": "{id} の固定を解除",
    "svc.logs": "ログ",
    "svc.notCloned.note":
      "まだクローンされていません — プロジェクトで同期を実行してください",
    "svc.sub.note": "親のシステムが管理",
    "svc.noCmds": "この環境のコマンドはありません",
    "svc.noRuntime": "実行環境なし",
    "svc.runsNothing.note":
      "何も実行しません。起動やヘルスチェックの対象はありません。エージェントはここで作業できます",
    "svc.runsNothing.title":
      "このリポジトリは何も実行しません（設定、ドキュメント、ルールセット、共有 CI）。サービスがないため、起動もヘルスチェックも行いません。",
    "svc.notCloned.title": "まだクローンされていません",
    "svc.notCloned": "未クローン",
    "svc.layers.title": "適用されたマニフェストのレイヤー",
    "svc.layers": "マニフェスト: {layers}",
    "svc.shared":
      "共有: これを定義する表示中のすべてのプロジェクトについて 1 回だけ表示",
    "svc.app.single": "単一リポジトリのアプリケーション",
    "svc.app.single.d": "各リポジトリがそれぞれ 1 つのアプリケーションです。",
    "svc.app.none": "アプリケーションに属さない",
    "svc.app.none.d": "表示中ですが、どのアプリケーションにも属していません。",
    "svc.owner": "オーナー",
    "svc.done": "✓ {time} で完了",
    "svc.failed": "✗ {time} で失敗",
    "svc.closed": "接続が切れました",
    "svc.openTab": "{url} を新しいタブで開く",
    "perf.noMetrics": "メトリクスは記録されていません。",
    "perf.noValues": "値は記録されていません",
    "perf.noData": "データは記録されていません。",
    "perf.pane.journeys": "ジャーニーの出力",
    "perf.pane.journeys.empty":
      "ジャーニーを実行すると出力が表示されます。実行ごとのレポートは reports/journeys/ に保存されます",
    "perf.pane.security": "セキュリティスキャンの出力",
    "perf.pane.security.empty":
      "セキュリティスキャンを実行すると出力が表示されます。ZAP のレポートは reports/security/ に保存されます",
    "perf.pane.suites": "スイートの出力",
    "perf.pane.suites.empty":
      "リポジトリのスイートを実行すると出力が表示されます",
    "perf.pane.playwright": "Playwright レポート",
    "perf.pane.playwright.empty":
      "テストを実行すると Playwright レポートが表示されます",
    "perf.pane.perf": "パフォーマンスレポート",
    "perf.pane.perf.empty":
      "パフォーマンステストを実行するとレポートが表示されます",
    "perf.col.metric": "メトリクス",
    "perf.col.expression": "式",
    "perf.col.actual": "実測値",
    "perf.col.status": "状態",
    "perf.passed": "合格",
    "perf.failed": "不合格",
    "perf.noThresholds": "しきい値は設定されていません。",
    "perf.col.check": "チェック",
    "perf.col.passes": "成功",
    "perf.col.fails": "失敗",
    "perf.col.passRate": "成功率",
    "perf.noChecks": "チェックは記録されていません。",
    "perf.col.scenario": "シナリオ",
    "perf.col.executor": "エグゼキューター",
    "perf.col.details": "詳細",
    "perf.noScenarios": "シナリオは記録されていません。",
    "perf.col.values": "値",
    "perf.pass": "合格",
    "perf.fail": "不合格",
    "perf.noCustom": "カスタムメトリクスは記録されていません。",
    "perf.summary": "概要",
    "perf.latency": "レイテンシ",
    "perf.throughput": "スループットとエラー",
    "perf.thresholds": "しきい値",
    "perf.scenarios": "シナリオ",
    "perf.checks": "チェック",
    "perf.custom": "カスタムメトリクス",
    "perf.modules": "モジュール: {n}",
    "perf.started": "開始: {at}",
    "perf.finished": "終了: {at}",
    "tst.openApp": "アプリを開く",
    "tst.openApp.link": "アプリを開く",
    "tst.idle": "待機中",
    "tst.layout.top.title": "操作パネルを上に",
    "tst.layout.top": "上",
    "tst.layout.side.title": "操作パネルを左に",
    "tst.layout.side": "横",
    "tst.run": "実行",
    "tst.p.browser": "ブラウザ",
    "tst.p.api": "API",
    "tst.p.smoke": "スモーク",
    "tst.p.perf": "性能",
    "tst.p.journeys": "ジャーニー",
    "tst.p.security": "セキュリティ",
    "tst.p.suites": "スイート",
    "tst.allModules": "すべてのモジュール",
    "tst.modules": "{n} 個のモジュール",
    "tst.apiUrl": "API の URL",
    "tst.apiUrl.ph": "任意で上書き。空欄ならリポジトリ/環境の既定値",
    "tst.localCheckout": "ローカルのチェックアウトを使う",
    "tst.scan": "スキャン",
    "tst.scan.baseline": "baseline: パッシブ、local + beta",
    "tst.scan.api": "api: OpenAPI、アクティブ、local のみ",
    "tst.scan.full": "full: アクティブな攻撃、local のみ",
    "tst.view.rendered": "レポート表示",
    "tst.view.raw": "生の出力",
    "tst.openTab": "新しいタブで開く",
    "tst.noSource":
      "この種類のソースリポジトリが見つかりません — プロジェクトか register-repos に追加してください。",
    "tst.source": "ソース:",
    "tst.unknown": "（不明）",
    "tst.noBranch": "（ブランチなし）",
    "tst.running": "実行中…",
    "tst.passedIn": "✓ {d} で合格",
    "tst.failedIn": "✗ {d} で失敗",
    "tst.passed": "合格（{d}）",
    "tst.failed": "失敗（{d}）",
    "tst.perfUnavailable":
      "構造化された性能レポートがありません。代わりに生の出力を表示します。",
    "tst.error": "エラー",
    "tst.rawEmpty": "性能テストの生の出力がここに表示されます。",
    "tst.risk.high": "高",
    "tst.risk.medium": "中",
    "tst.risk.low": "低",
    "tst.risk.info": "情報",
    "tst.sec.head": "{mode} スキャン · {env} · {at}",
    "tst.sec.new": "新規",
    "tst.sec.failed": "スキャンに失敗しました: {error}",
    "tst.sec.report": "レポート",
    "tst.sec.newOne": "新規",
    "tst.perfLoadFailed": "性能レポートを読み込めませんでした（{status}）",
    "tst.svc.none": "{env} に登録済みのサービスはありません。",
    "tst.svc.how": "{file} に {block} ブロックを追加してください。",
    "tst.svc.noCaps": "この環境で使える操作はありません",
    "tst.detach": "切り離す",
    "tst.stop": "停止",
    "tst.detached": "切り離しました",
    "tst.stopped": "停止しました",
    "tst.runningCmd": "{what} を実行中…",
    "rel.deployTo": "デプロイ先:",
    "rel.target": "デプロイ先",
    "rel.refresh.title": "デプロイ状態を再チェック",
    "rel.refresh": "更新",
    "rel.idle": "待機中",
    "rel.waves.title": "ウェーブの割り当てを編集",
    "rel.waves": "ウェーブ…",
    "rel.deployAll": "すべてデプロイ →",
    "rel.readOnly.title":
      "デプロイはオフです。有効にするには __DEN_CONFIG_FILE__ で release.deploy: true を設定してください。",
    "rel.readOnly": "読み取り専用",
    "rel.loading": "デプロイ状態を読み込み中",
    "rel.loading.sub":
      "すべてのリポジトリを GitHub と照合しています — 1 分ほどかかることがあります。",
    "rel.close": "閉じる",
    "rel.col.repo": "リポジトリ",
    "rel.col.deployedAt": "デプロイ日時",
    "rel.col.deployer": "デプロイした人",
    "rel.col.source": "ソース",
    "rel.col.deployed": "デプロイ済み",
    "rel.col.branch": "ブランチ",
    "rel.col.status": "状態",
    "rel.col.deploy": "デプロイ",
    "rel.col.run": "デプロイ実行",
    "rel.noEnv": "デプロイ環境が設定されていません",
    "rel.refreshing": "更新中…",
    "rel.checking": "デプロイ状態をチェック中…",
    "rel.error": "エラー: {error}",
    "rel.updated": "{n} 個のリポジトリ · {time} に更新",
    "rel.loadFailed": "状態を読み込めませんでした",
    "rel.rechecking": "{env} を再チェック中",
    "rel.checkingEnv": "{env} をチェック中",
    "rel.comparing":
      "すべてのリポジトリを GitHub と比較しています — 1 分ほどかかることがあります。",
    "rel.none":
      "チェックするリポジトリがありません。リポジトリの {file} に、各環境のデプロイ済みコミットの読み取り元を示す {block} ブロックを追加してください。",
    "rel.via": "{source} 経由",
    "rel.srcBranch": "この環境のデプロイ元ブランチ",
    "rel.ghEnv": "GitHub の Environment",
    "rel.automated": "自動",
    "rel.viewOnGh": "GitHub で {who} を見る",
    "rel.openWorkflow": "GitHub で {repo} の {workflow} を開く",
    "rel.wave": "ウェーブ",
    "rel.deploy": "デプロイ →",
    "rel.run.success": "成功",
    "rel.run.failed": "失敗",
    "rel.run.skipped": "スキップ",
    "rel.run.dispatching": "起動中…",
    "rel.run.queued": "待機中",
    "rel.run.running": "実行中",
    "rel.noDate":
      "サービスはコミットを報告しますが、デプロイ日時は報告しません",
    "rel.never": "なし",
    "rel.dep.title": "{repo} をデプロイ → {env}",
    "rel.dep.ref": "ブランチ / ref",
    "rel.cancel": "キャンセル",
    "rel.dep.go": "デプロイ",
    "rel.hot.drift": "（デプロイ済み: {status}）",
    "rel.hot":
      "{hotfix}: main 以外のブランチ {branch} を {prod} にデプロイします{drift}。prod は main のみという方針を迂回します — 緊急の修正の場合だけ進めてください。",
    "rel.hot.word": "ホットフィックス",
    "rel.prodWord": "本番",
    "rel.prodDeploy": "本番環境へのデプロイです。",
    "rel.typeProd": "確認のため {word} と入力してください",
    "rel.typeBranch":
      "ホットフィックスを確認するため、ブランチ名 {branch} を入力してください",
    "rel.deployHotfix": "ホットフィックスをデプロイ →",
    "rel.plan.wave": "ウェーブ {wave} · {n} 個のリポジトリ",
    "rel.all.mainOnly":
      "prod への一括デプロイは main のみです。次のリポジトリは別のブランチに設定されています: {repos}。設定を直すか、リポジトリごとにホットフィックスを使ってください。",
    "rel.all.prod":
      "{n} 個のリポジトリの main を {waves} ウェーブで本番にデプロイします。次のウェーブは前のウェーブの成功後に始まります。",
    "rel.all.title": "すべてデプロイ → {env}",
    "rel.all.none": "有効なリポジトリはありません。",
    "rel.all.hint":
      "バックエンド（小さいウェーブ）が先にデプロイされます。次のウェーブは前のウェーブが成功してから始まります（起動の間隔は 20 秒）。",
    "rel.wave.on": "有効",
    "rel.wave.title": "ウェーブの割り当て",
    "rel.wave.col": "ウェーブ",
    "rel.wave.workflow": "ワークフロー",
    "rel.wave.enabled": "有効",
    "rel.wave.hint":
      "自分用の {mine}（コミットされません）に保存します。{shared} の共有の既定値は変わりません。小さい番号のウェーブから先にデプロイされます。",
    "rel.wave.save": "保存（自分用）",
    "rel.wave.saveFailed": "保存に失敗しました: {error}",
    "rel.all.label": "すべて → {env}",
    "rel.tab": "デプロイ {label}",
    "rel.requesting": "デプロイを要求中 {label}",
    "rel.starting": "{label} を開始中…",
    "rel.requestId": "（リクエスト ID {id}）",
    "rel.notStarted": "デプロイは開始されませんでした",
    "rel.startFailed": "デプロイを開始できませんでした: {error}",
    "rel.attaching": "デプロイに接続中…",
    "rel.finished": "デプロイ完了",
    "rel.disconnected": "接続が切れました — リリースを開き直すと再接続します",
    "rel.finishedRechecking": "デプロイ完了 — 再チェック中…",
    "rel.busy.any": "CD の実行が進行中です — 終わるまでお待ちください",
    "rel.busy.this": "このリポジトリはデプロイ中です",
    "rel.busy.ext": "{repo} → {env} の CD 実行がすでに進行中です",
    "rel.busy.extUnknown":
      "{repo} の CD 実行が進行中です。デプロイ先の環境がわからないため、新しいデプロイはできません",
    "rel.st.noBranch": "{branch} ブランチを読み込めませんでした",
    "rel.st.noSource": "? {file} に {env} のリリース元がありません",
    "rel.st.versionErr": "✗ バージョンエンドポイント: {error}",
    "rel.st.noRun": "? {branch} で成功したデプロイ実行がありません",
    "rel.st.deploymentsErr": "✗ デプロイ API のエラー",
    "rel.st.noDeploy": "? {env} への {workflow} の成功したデプロイがありません",
    "rel.st.lastFailed": "? 最後の CD デプロイ: {state}（成功なし）",
    "rel.st.runConcl": "✗ デプロイ実行: {state} — 反映されていません",
    "rel.st.newer": "⚠ 新しいデプロイ: {state} @ {at}",
    "rel.st.upToDate": "✓ 最新",
    "rel.st.compareErr": "✗ ずれ（比較 API のエラー）",
    "rel.st.behind": "✗ {branch} より {n} コミット遅れ",
    "rel.st.off": "⚠ {branch} から分岐（{branch} +{ahead}/-{behind}）",
    "rel.st.ahead": "⚠ {branch} より {n} コミット先行",
    "rel.st.drift": "✗ ずれ（status={status}）",
    "rel.src.version": "バージョンエンドポイント",
    "rel.src.run": "ワークフロー実行",
    "rel.src.deployment": "GitHub のデプロイ",
    "view.all": "すべてのアクティブなプロジェクト",
    "view.one": "プロジェクト {name}",
    "view.note":
      "上部バーのビューに合わせて {what} を表示しています。変更はそちらで。",
    "ag.pin": "先頭に固定",
    "ag.unpin": "固定を解除",
    "ag.pinned": "{id} を固定しました",
    "ag.unpinned": "{id} の固定を解除しました",
    "ag.band.pinned": "固定",
    "ag.band.mine": "その他(自分の並び順)",
    "ag.by.mine": "自分の順",
    "ag.hint.pin": "Alt + P でエージェントを固定または解除します。",
    "set.agents.pins": "ピン留めしたエージェント",
    "set.agents.pins.d":
      "ピン留めしたエージェントは一覧の一番上に表示されます。",
    "set.agents.pins.n": "ピン留め {n} 件",
    "set.agents.pins.clear": "すべて解除",
    "set.agents.my_order": "自分の並び順",
    "set.agents.my_order.d": "エージェントのページでドラッグして決めます。",
    "set.agents.my_order.clear": "並び順をリセット",
    "set.agents.list_view": "エージェント一覧の表示",
    "set.agents.list_view.d":
      "「対応順」は対応が必要なエージェントを先頭に、「プロジェクト」はプロジェクトごとに、「自分の順」は設定した順に並べます。固定したエージェントは3つとも先頭に残ります。",
    "set.agents.list_view.o.need": "対応順",
    "set.agents.list_view.o.project": "プロジェクト",
    "set.agents.list_view.o.mine": "自分の順",
    "ag.markSeen": "すべて確認済みにする",
    "ag.markedSeen": "完了した {n} 件のエージェントを確認済みにしました",
    "ag.import": "インポート…",
    "ag.full": "全画面",
    "ag.fullTip": "全画面 (F)",
    "ag.fullExit": "全画面を終了",
    "ag.fullExitTip": "全画面を終了 (Esc)",
    "ag.startMore": "エージェントを開始するその他の方法",
    "ag.new": "新しいエージェント",
    "ag.none.yet": "エージェントはまだありません",
    "ag.none.den":
      "この __DEN_TITLE__ にはエージェントがまだありません。1つ開始して、{ws} のセットアップを頼んでください。",
    "sa.why.login": "Claude へのログインが必要です。",
    "sa.why.stopped": "停止しました: {why}",
    "sa.why.silent": "理由を表示せずに停止しました。",
    "sa.signIn": "ログイン",
    "sa.retry": "再試行",
    "ag.bar.by.need": "必要度順",
    "ag.bar.by.project": "プロジェクト別",
    "ag.bar.by.mine": "自分の順",
    "ag.bar.by.group": "グループ別",
    "ag.bar.addLabel": "エージェントを開始またはインポート",
    "ag.bar.start": "エージェントを開始",
    "phm.search": "検索",
    "phm.appearance": "ライトまたはダーク",
    "phm.health": "Denの状態",
    "phm.menu": "メニュー",
    "phm.menuBad": "メニュー。Denに問題があります",
    "phm.healthBadOne": "Denの状態 · 問題 1 件",
    "phm.healthBadMany": "Denの状態 · 問題 {n} 件",
  };
})((window.denMessages = window.denMessages || {}));

(function (m) {
  Object.assign(m.ja, {
    "set.server.team_version":
      "管理者がこの __DEN_TITLE__ を新しいバージョンに移したとき",
    "set.server.team_version.d":
      "通知のみ: ベルでお知らせし、更新は好きなときに行います。確認してから更新: まず __DEN_TITLE__ が確認し、そのあとエージェントのターンの合間に更新して再起動します。自動で更新: エージェントのターンの合間に更新して再起動します。オフ: 何も起きません。管理者の __DEN_TITLE__ はこれではなく npm に従います。",
    "set.server.team_version.o.notify": "通知のみ",
    "set.server.team_version.o.ask": "確認してから更新",
    "set.server.team_version.o.auto": "自動で更新",
    "set.server.team_version.o.off": "オフ",
    "set.server.team_version.find":
      "更新 アップデート 管理者 バージョン 追従 通知",
    "set.server.maintainer": "この __DEN_TITLE__ のバージョンの管理者",
    "set.server.maintainer.d":
      "全員のバージョンを動かすのは1人です。その人の __DEN_TITLE__ が npm を見てピンをコミットし、ほかの __DEN_TITLE__ はそれに従います。交代するには、プルリクエストで名前を変えます。",
    "set.server.maintainer.find": "管理者 メンテナー バージョン 追従",
    "set.ui.maint.me":
      "この __DEN_TITLE__ のバージョンはあなたが管理しています",
    "set.ui.maint.by": "管理者: @{login}",
    "set.ui.maint.none":
      "この __DEN_TITLE__ のバージョンを管理する人はいません",
  });
})(window.denMessages);

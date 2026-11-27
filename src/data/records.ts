import type { AppRecord } from "../record.ts";

/**
 * The reviewed app identity dataset (data only; the format and its rules are
 * in ../record.ts and ../validate.ts, the protocol in ADR-0029).
 *
 * Every record says where it came from (`source`) and when a person last
 * reviewed it (`reviewed`):
 * - `curated`: written by hand from vendor documentation and store listings;
 * - `legacy-sapphire`: carried over from the legacy Sapphire exe↔package list
 *   after correction and verification;
 * - `scoop-lawnicons`: proposed by `scripts/app-identity.ts candidates`
 *   (Scoop shortcut names × Lawnicons appfilter names) and accepted in review.
 * `windows.aumid` lists Win32 AppUserModelIDs observed on real shortcuts by
 * `scripts/app-identity.ts scan` (2026-11-27) on records that already
 * resolved by executable there; versioned (`Zotero.Zotero.6.0.36`), hashed
 * (`Blend.f01f3b9e`), and path-derived ids were left out.
 * `xref.winget` lists only ids found in the winget source index
 * (`scripts/app-identity.ts winget`). Nothing enters this file unreviewed;
 * candidate lists live outside the repository.
 */
export const APP_RECORDS: readonly AppRecord[] = [
  // Browsers
  {
    id: "Google.Chrome",
    name: "Google Chrome",
    windows: { exe: ["chrome.exe"], aumid: ["Chrome"] },
    android: ["com.android.chrome"],
    xref: { winget: ["Google.Chrome"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Microsoft.Edge",
    name: "Microsoft Edge",
    windows: { exe: ["msedge.exe"], aumid: ["MSEdge"] },
    android: ["com.microsoft.emmx", "com.microsoft.emmx.dev", "com.microsoft.emmx.beta", "com.microsoft.emmx.canary"],
    xref: { winget: ["Microsoft.Edge"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Mozilla.Firefox",
    name: "Mozilla Firefox",
    windows: { exe: ["firefox.exe"] },
    android: ["org.mozilla.firefox"],
    xref: { winget: ["Mozilla.Firefox"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Brave.Brave",
    name: "Brave",
    windows: { exe: ["brave.exe"] },
    android: ["com.brave.browser"],
    xref: { winget: ["Brave.Brave"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Opera.Opera",
    name: "Opera",
    windows: { exe: ["opera.exe"] },
    android: ["com.opera.browser"],
    xref: { winget: ["Opera.Opera"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Opera.OperaGX",
    name: "Opera GX",
    windows: { exe: ["opera_gx.exe"] },
    android: ["com.opera.gx"],
    xref: { winget: ["Opera.OperaGX"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Vivaldi.Vivaldi",
    name: "Vivaldi",
    windows: { exe: ["vivaldi.exe"] },
    android: ["com.vivaldi.browser"],
    xref: { winget: ["Vivaldi.Vivaldi"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "TheBrowserCompany.Arc",
    name: "Arc",
    windows: { exe: ["arc.exe"], msix: ["TheBrowserCompany.Arc_ttt1ap7aakyb4"] },
    android: ["company.thebrowser.arc"],
    xref: { winget: ["TheBrowserCompany.Arc"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Tencent.QQBrowser",
    name: "QQ Browser",
    windows: { exe: ["qqbrowser.exe"] },
    android: ["com.tencent.mtt"],
    xref: { winget: ["Tencent.QQBrowser"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Alibaba.Quark",
    name: "Quark",
    windows: { exe: ["quark.exe"] },
    android: ["com.quark.browser"],
    xref: { winget: ["Alibaba.Quark"] },
    source: "curated",
    reviewed: "2026-11-24"
  },

  // Messaging and meetings
  {
    id: "Tencent.WeChat",
    name: "WeChat",
    windows: { exe: ["wechat.exe", "weixin.exe"] },
    android: ["com.tencent.mm"],
    xref: { winget: ["Tencent.WeChat", "Tencent.WeChat.Universal"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Tencent.QQ",
    name: "QQ",
    windows: { exe: ["qq.exe"], aumid: ["QQ"] },
    android: ["com.tencent.mobileqq"],
    xref: { winget: ["Tencent.QQ.NT"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Tencent.TIM",
    name: "TIM",
    windows: { exe: ["tim.exe"] },
    android: ["com.tencent.tim"],
    xref: { winget: ["Tencent.TIM"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Tencent.WeCom",
    name: "WeCom",
    windows: { exe: ["wxwork.exe"] },
    android: ["com.tencent.wework"],
    xref: { winget: ["Tencent.WeCom"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Alibaba.DingTalk",
    name: "DingTalk",
    windows: { exe: ["dingtalk.exe", "dingtalklauncher.exe"] },
    android: ["com.alibaba.android.rimet"],
    xref: { winget: ["Alibaba.DingTalk.Mainland", "Alibaba.DingTalk.Overseas"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "ByteDance.Feishu",
    name: "Feishu / Lark",
    windows: { exe: ["feishu.exe", "lark.exe"], aumid: ["com.electron.Feishu"] },
    android: ["com.ss.android.lark"],
    xref: { winget: ["ByteDance.Feishu", "ByteDance.Lark"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Tencent.TencentMeeting",
    name: "Tencent Meeting",
    windows: { exe: ["wemeetapp.exe"] },
    android: ["com.tencent.wemeet.app"],
    xref: { winget: ["Tencent.TencentMeeting"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Zoom.Zoom",
    name: "Zoom",
    windows: { exe: ["zoom.exe"] },
    android: ["us.zoom.videomeetings"],
    xref: { winget: ["Zoom.Zoom"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.Teams",
    name: "Microsoft Teams",
    windows: { exe: ["ms-teams.exe", "teams.exe"], msix: ["MSTeams_8wekyb3d8bbwe"] },
    android: ["com.microsoft.teams"],
    xref: { winget: ["Microsoft.Teams"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.Skype",
    name: "Skype",
    windows: { exe: ["skype.exe"] },
    android: ["com.skype.raider"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Telegram.Telegram",
    name: "Telegram",
    windows: { exe: ["telegram.exe"] },
    android: ["org.telegram.messenger"],
    xref: { winget: ["Telegram.TelegramDesktop"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Discord.Discord",
    name: "Discord",
    windows: { exe: ["discord.exe"] },
    android: ["com.discord"],
    xref: { winget: ["Discord.Discord"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "SlackTechnologies.Slack",
    name: "Slack",
    windows: { exe: ["slack.exe"] },
    android: ["com.Slack"],
    xref: { winget: ["SlackTechnologies.Slack"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "WhatsApp.WhatsApp",
    name: "WhatsApp",
    windows: { exe: ["whatsapp.exe"], msix: ["5319275A.WhatsAppDesktop_cv1g1gvanyjgm"] },
    android: ["com.whatsapp"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "OpenWhisperSystems.Signal",
    name: "Signal",
    windows: { exe: ["signal.exe"] },
    android: ["org.thoughtcrime.securesms"],
    xref: { winget: ["OpenWhisperSystems.Signal"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "LINE.LINE",
    name: "LINE",
    windows: { exe: ["line.exe"] },
    android: ["jp.naver.line.android"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Kakao.KakaoTalk",
    name: "KakaoTalk",
    windows: { exe: ["kakaotalk.exe"] },
    android: ["com.kakao.talk"],
    xref: { winget: ["Kakao.KakaoTalk"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "NetEase.MailMaster",
    name: "NetEase Mail Master",
    windows: { exe: ["mailmaster.exe"], aumid: ["MailMaster"] },
    android: ["com.netease.mail"],
    xref: { winget: ["NetEase.MailMaster"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Microsoft.Outlook",
    name: "Microsoft Outlook",
    windows: { exe: ["outlook.exe", "olk.exe"], msix: ["Microsoft.OutlookForWindows_8wekyb3d8bbwe"] },
    android: ["com.microsoft.office.outlook"],
    xref: { winget: ["Microsoft.Outlook"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Mozilla.Thunderbird",
    name: "Thunderbird",
    windows: { exe: ["thunderbird.exe"] },
    android: ["net.thunderbird.android", "com.fsck.k9"],
    xref: { winget: ["Mozilla.Thunderbird"] },
    source: "curated",
    reviewed: "2026-11-24"
  },

  // Music and video
  {
    id: "Spotify.Spotify",
    name: "Spotify",
    windows: { exe: ["spotify.exe"], msix: ["SpotifyAB.SpotifyMusic_zpdnekdrzrea0"] },
    android: ["com.spotify.music"],
    xref: { winget: ["Spotify.Spotify"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "NetEase.CloudMusic",
    name: "NetEase Cloud Music",
    windows: { exe: ["cloudmusic.exe"] },
    android: ["com.netease.cloudmusic"],
    xref: { winget: ["NetEase.CloudMusic"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Tencent.QQMusic",
    name: "QQ Music",
    windows: { exe: ["qqmusic.exe"] },
    android: ["com.tencent.qqmusic"],
    xref: { winget: ["Tencent.QQMusic"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "KuGou.KuGouMusic",
    name: "KuGou",
    windows: { exe: ["kugou.exe"] },
    android: ["com.kugou.android"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Kuwo.KuwoMusic",
    name: "Kuwo",
    windows: { exe: ["kwmusic.exe"] },
    android: ["cn.kuwo.player"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Apple.iTunes",
    name: "iTunes / Apple Music",
    windows: { exe: ["itunes.exe"] },
    android: ["com.apple.android.music"],
    xref: { winget: ["Apple.iTunes"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "PeterPawlowski.foobar2000",
    name: "foobar2000",
    windows: { exe: ["foobar2000.exe"] },
    android: ["com.foobar2000.foobar2000"],
    xref: { winget: ["PeterPawlowski.foobar2000"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "VideoLAN.VLC",
    name: "VLC",
    windows: { exe: ["vlc.exe"] },
    android: ["org.videolan.vlc"],
    xref: { winget: ["VideoLAN.VLC"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Bilibili.Bilibili",
    name: "bilibili",
    windows: { exe: ["哔哩哔哩.exe", "bilibili.exe"], aumid: ["BiliBiliPC"] },
    android: ["tv.danmaku.bili"],
    xref: { winget: ["Bilibili.Bilibili"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "iQIYI.iQIYI",
    name: "iQIYI",
    windows: { exe: ["qyclient.exe", "iqiyi.exe"] },
    android: ["com.qiyi.video"],
    xref: { winget: ["iQIYI.iQIYI"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Tencent.TencentVideo",
    name: "Tencent Video",
    windows: { exe: ["qqlive.exe"] },
    android: ["com.tencent.qqlive"],
    xref: { winget: ["Tencent.TencentVideo"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Netflix.Netflix",
    name: "Netflix",
    windows: { exe: ["netflix.exe"], msix: ["4DF9E0F8.Netflix_mcm4njqhnhss8"] },
    android: ["com.netflix.mediaclient"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "ByteDance.CapCut",
    name: "CapCut / JianYing",
    windows: { exe: ["capcut.exe", "jianyingpro.exe"], aumid: ["Bytedance.JianyingPro"] },
    android: ["com.lemon.lvoverseas", "com.lemon.lv"],
    xref: { winget: ["ByteDance.CapCut"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "ByteDance.Douyin",
    name: "Douyin",
    windows: { exe: ["douyin.exe"] },
    android: ["com.ss.android.ugc.aweme"],
    xref: { winget: ["ByteDance.Douyin"] },
    source: "curated",
    reviewed: "2026-11-24"
  },

  // Games and launchers
  {
    id: "Valve.Steam",
    name: "Steam",
    windows: { exe: ["steam.exe"] },
    android: ["com.valvesoftware.android.steam.community"],
    xref: { winget: ["Valve.Steam"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "EpicGames.EpicGamesLauncher",
    name: "Epic Games Launcher",
    windows: { exe: ["epicgameslauncher.exe"] },
    android: ["com.epicgames.portal"],
    xref: { winget: ["EpicGames.EpicGamesLauncher"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Blizzard.BattleNet",
    name: "Battle.net",
    windows: { exe: ["battle.net.exe", "battle.net launcher.exe"] },
    android: ["com.blizzard.messenger"],
    xref: { winget: ["Blizzard.BattleNet"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.Xbox",
    name: "Xbox",
    windows: { msix: ["Microsoft.GamingApp_8wekyb3d8bbwe"] },
    android: ["com.microsoft.xboxone.smartglass"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Mojang.MinecraftLauncher",
    name: "Minecraft Launcher",
    windows: { exe: ["minecraftlauncher.exe"] },
    android: ["com.mojang.minecraftpe"],
    xref: { winget: ["Mojang.MinecraftLauncher"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Roblox.Roblox",
    name: "Roblox",
    windows: { exe: ["robloxplayerbeta.exe", "robloxplayerlauncher.exe"] },
    android: ["com.roblox.client"],
    xref: { winget: ["Roblox.Roblox"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "HoYoverse.GenshinImpact",
    name: "Genshin Impact",
    windows: { exe: ["yuanshen.exe", "genshinimpact.exe"] },
    android: ["com.miHoYo.GenshinImpact", "com.miHoYo.Yuanshen"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "HoYoverse.StarRail",
    name: "Honkai: Star Rail",
    windows: { exe: ["starrail.exe"] },
    android: ["com.HoYoverse.hkrpgoversea", "com.miHoYo.hkrpg"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "NetEase.UU",
    name: "NetEase UU",
    windows: { exe: ["uu.exe", "uu_launcher.exe"] },
    android: ["com.netease.uu"],
    source: "curated",
    reviewed: "2026-11-24"
  },

  // Productivity and notes
  {
    id: "Notion.Notion",
    name: "Notion",
    windows: { exe: ["notion.exe"], aumid: ["com.electron.notion"] },
    android: ["notion.id"],
    xref: { winget: ["Notion.Notion"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Obsidian.Obsidian",
    name: "Obsidian",
    windows: { exe: ["obsidian.exe"], aumid: ["md.obsidian"] },
    android: ["md.obsidian"],
    xref: { winget: ["Obsidian.Obsidian"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Evernote.Evernote",
    name: "Evernote",
    windows: { exe: ["evernote.exe"] },
    android: ["com.evernote"],
    xref: { winget: ["Evernote.Evernote"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.OneNote",
    name: "Microsoft OneNote",
    windows: { exe: ["onenote.exe"], aumid: ["Microsoft.Office.ONENOTE.EXE.15"] },
    android: ["com.microsoft.office.onenote"],
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Microsoft.Word",
    name: "Microsoft Word",
    windows: { exe: ["winword.exe"], aumid: ["Microsoft.Office.WINWORD.EXE.15"] },
    android: ["com.microsoft.office.word"],
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Microsoft.Excel",
    name: "Microsoft Excel",
    windows: { exe: ["excel.exe"], aumid: ["Microsoft.Office.EXCEL.EXE.15"] },
    android: ["com.microsoft.office.excel"],
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Microsoft.PowerPoint",
    name: "Microsoft PowerPoint",
    windows: { exe: ["powerpnt.exe"], aumid: ["Microsoft.Office.POWERPNT.EXE.15"] },
    android: ["com.microsoft.office.powerpoint"],
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Microsoft.OneDrive",
    name: "OneDrive",
    windows: { exe: ["onedrive.exe"], aumid: ["Microsoft.SkyDrive.Desktop"] },
    android: ["com.microsoft.skydrive"],
    xref: { winget: ["Microsoft.OneDrive"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Microsoft.ToDo",
    name: "Microsoft To Do",
    windows: { msix: ["Microsoft.Todos_8wekyb3d8bbwe"] },
    android: ["com.microsoft.todos"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Kingsoft.WPSOffice",
    name: "WPS Office",
    windows: { exe: ["wps.exe", "ksolaunch.exe", "wpsoffice.exe"] },
    android: ["cn.wps.moffice_eng", "cn.wps.moffice_i18n"],
    xref: { winget: ["Kingsoft.WPSOffice", "Kingsoft.WPSOffice.CN"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Doist.Todoist",
    name: "Todoist",
    windows: { exe: ["todoist.exe"], aumid: ["com.todoist"] },
    android: ["com.todoist"],
    xref: { winget: ["Doist.Todoist"] },
    source: "curated",
    reviewed: "2026-11-27"
  },
  {
    id: "Appest.TickTick",
    name: "TickTick",
    windows: { exe: ["ticktick.exe"] },
    android: ["com.ticktick.task"],
    xref: { winget: ["Appest.TickTick"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Joplin.Joplin",
    name: "Joplin",
    windows: { exe: ["joplin.exe"] },
    android: ["net.cozic.joplin"],
    xref: { winget: ["Joplin.Joplin"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Logseq.Logseq",
    name: "Logseq",
    windows: { exe: ["logseq.exe"] },
    android: ["com.logseq.app"],
    xref: { winget: ["Logseq.Logseq"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Xmind.Xmind",
    name: "Xmind",
    windows: { exe: ["xmind.exe"] },
    android: ["net.xmind.doughnut"],
    xref: { winget: ["Xmind.Xmind"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Anki.Anki",
    name: "Anki",
    windows: { exe: ["anki.exe"] },
    android: ["com.ichi2.anki"],
    xref: { winget: ["Anki.Anki"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "DigitalScholar.Zotero",
    name: "Zotero",
    windows: { exe: ["zotero.exe"] },
    android: ["org.zotero.android"],
    xref: { winget: ["DigitalScholar.Zotero"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Atlassian.Trello",
    name: "Trello",
    windows: { exe: ["trello.exe"] },
    android: ["com.trello"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Adobe.Acrobat",
    name: "Adobe Acrobat",
    windows: { exe: ["acrobat.exe", "acrord32.exe", "acrobatreaderdc.exe"] },
    android: ["com.adobe.reader"],
    xref: { winget: ["Adobe.Acrobat.Pro", "Adobe.Acrobat.Reader.64-bit"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Adobe.Photoshop",
    name: "Adobe Photoshop",
    windows: { exe: ["photoshop.exe"] },
    android: ["com.adobe.photoshop.retail", "com.adobe.psmobile"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Adobe.Lightroom",
    name: "Adobe Lightroom",
    windows: { exe: ["lightroom.exe"] },
    android: ["com.adobe.lrmobile"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Figma.Figma",
    name: "Figma",
    windows: { exe: ["figma.exe"] },
    android: ["com.figma.mirror"],
    xref: { winget: ["Figma.Figma"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Canva.Canva",
    name: "Canva",
    windows: { exe: ["canva.exe"] },
    android: ["com.canva.editor"],
    xref: { winget: ["Canva.Canva"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "KDE.Krita",
    name: "Krita",
    windows: { exe: ["krita.exe"] },
    android: ["org.krita"],
    xref: { winget: ["KDE.Krita"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Youdao.YoudaoDict",
    name: "Youdao Dictionary",
    windows: { exe: ["youdaodict.exe"] },
    android: ["com.youdao.dict"],
    xref: { winget: ["Youdao.YoudaoTranslate"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "DeepL.DeepL",
    name: "DeepL",
    windows: { exe: ["deepl.exe"] },
    android: ["com.deepl.mobiletranslator"],
    xref: { winget: ["DeepL.DeepL"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "MathWorks.MATLAB",
    name: "MATLAB",
    windows: { exe: ["matlab.exe"] },
    android: ["com.mathworks.matlabmobile"],
    source: "curated",
    reviewed: "2026-11-24"
  },

  // AI assistants
  {
    id: "OpenAI.ChatGPT",
    name: "ChatGPT",
    windows: { exe: ["chatgpt.exe"], msix: ["OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0"] },
    android: ["com.openai.chatgpt"],
    xref: { winget: ["OpenAI.ChatGPT"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Anthropic.Claude",
    name: "Claude",
    windows: { exe: ["claude.exe"] },
    android: ["com.anthropic.claude"],
    xref: { winget: ["Anthropic.Claude"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "MoonshotAI.Kimi",
    name: "Kimi",
    windows: { exe: ["kimi.exe"] },
    android: ["com.moonshot.kimichat"],
    xref: { winget: ["MoonshotAI.Kimi"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "ByteDance.Doubao",
    name: "Doubao",
    windows: { exe: ["doubao.exe"] },
    android: ["com.larus.nova"],
    xref: { winget: ["ByteDance.Doubao"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.Copilot",
    name: "Microsoft Copilot",
    windows: { msix: ["Microsoft.Copilot_8wekyb3d8bbwe"] },
    android: ["com.microsoft.copilot"],
    xref: { winget: ["Microsoft.Copilot"] },
    source: "curated",
    reviewed: "2026-11-24"
  },

  // Cloud storage and transfer
  {
    id: "Baidu.BaiduNetdisk",
    name: "Baidu Netdisk",
    windows: { exe: ["baidunetdisk.exe"] },
    android: ["com.baidu.netdisk"],
    xref: { winget: ["Baidu.BaiduNetdisk"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Alibaba.AliyunDrive",
    name: "Alibaba Cloud Drive",
    windows: { exe: ["aliyundrive.exe"] },
    android: ["com.alicloud.databox"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Google.GoogleDrive",
    name: "Google Drive",
    windows: { exe: ["googledrivefs.exe", "googledrive.exe"] },
    android: ["com.google.android.apps.docs"],
    xref: { winget: ["Google.GoogleDrive"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Dropbox.Dropbox",
    name: "Dropbox",
    windows: { exe: ["dropbox.exe"] },
    android: ["com.dropbox.android"],
    xref: { winget: ["Dropbox.Dropbox"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Thunder.Thunder",
    name: "Thunder",
    windows: { exe: ["thunder.exe"] },
    android: ["com.xunlei.downloadprovider"],
    xref: { winget: ["Thunder.Thunder"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "LocalSend.LocalSend",
    name: "LocalSend",
    windows: { exe: ["localsend_app.exe", "localsend.exe"] },
    android: ["org.localsend.localsend_app"],
    xref: { winget: ["LocalSend.LocalSend"] },
    source: "curated",
    reviewed: "2026-11-24"
  },

  // Remote access, network, security
  {
    id: "Youqu.ToDesk",
    name: "ToDesk",
    windows: { exe: ["todesk.exe"] },
    android: ["youqu.android.todesk"],
    xref: { winget: ["Youqu.ToDesk"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "TeamViewer.TeamViewer",
    name: "TeamViewer",
    windows: { exe: ["teamviewer.exe"] },
    android: ["com.teamviewer.teamviewer.market.mobile"],
    xref: { winget: ["TeamViewer.TeamViewer"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "AnyDesk.AnyDesk",
    name: "AnyDesk",
    windows: { exe: ["anydesk.exe"] },
    android: ["com.anydesk.anydeskandroid"],
    xref: { winget: ["AnyDesk.AnyDesk"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Oray.SunLogin",
    name: "Sunlogin",
    windows: { exe: ["sunloginclient.exe"] },
    android: ["com.oray.sunlogin"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Termius.Termius",
    name: "Termius",
    windows: { exe: ["termius.exe"] },
    android: ["com.server.auditor.ssh.client"],
    xref: { winget: ["Termius.Termius"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Clash.Clash",
    name: "Clash (Verge, for Windows)",
    windows: { exe: ["clash-verge.exe", "clash verge.exe", "clash for windows.exe"] },
    android: ["com.github.kr328.clash"],
    xref: { winget: ["ClashVergeRev.ClashVergeRev"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "2dust.v2rayN",
    name: "v2rayN",
    windows: { exe: ["v2rayn.exe"] },
    android: ["com.v2ray.ang"],
    xref: { winget: ["2dust.v2rayN"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Bitwarden.Bitwarden",
    name: "Bitwarden",
    windows: { exe: ["bitwarden.exe"] },
    android: ["com.x8bit.bitwarden"],
    xref: { winget: ["Bitwarden.Bitwarden"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "AgileBits.1Password",
    name: "1Password",
    windows: { exe: ["1password.exe"] },
    android: ["com.onepassword.android", "com.agilebits.onepassword"],
    xref: { winget: ["AgileBits.1Password"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "KeePassXCTeam.KeePassXC",
    name: "KeePassXC",
    windows: { exe: ["keepassxc.exe"] },
    android: ["com.kunzisoft.keepass.free", "com.kunzisoft.keepass.libre"],
    xref: { winget: ["KeePassXCTeam.KeePassXC"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Proton.ProtonVPN",
    name: "Proton VPN",
    windows: { exe: ["protonvpn.exe"] },
    android: ["ch.protonvpn.android"],
    xref: { winget: ["Proton.ProtonVPN"] },
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Google.Earth",
    name: "Google Earth",
    windows: { exe: ["googleearth.exe"] },
    android: ["com.google.earth"],
    xref: { winget: ["Google.EarthPro"] },
    source: "curated",
    reviewed: "2026-11-24"
  },

  // Windows system apps
  {
    id: "Microsoft.Calculator",
    name: "Calculator",
    windows: { exe: ["calc.exe"], msix: ["Microsoft.WindowsCalculator_8wekyb3d8bbwe"] },
    android: ["com.google.android.calculator", "com.android.calculator2"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.WindowsSettings",
    name: "Settings",
    windows: { msix: ["windows.immersivecontrolpanel_cw5n1h2txyewy"] },
    android: ["com.android.settings"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.Store",
    name: "Microsoft Store",
    windows: { msix: ["Microsoft.WindowsStore_8wekyb3d8bbwe"] },
    android: ["com.android.vending"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.Photos",
    name: "Photos",
    windows: { msix: ["Microsoft.Windows.Photos_8wekyb3d8bbwe"] },
    android: ["com.google.android.apps.photos"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.Camera",
    name: "Camera",
    windows: { msix: ["Microsoft.WindowsCamera_8wekyb3d8bbwe"] },
    android: ["com.google.android.GoogleCamera", "com.android.camera2"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.Clock",
    name: "Clock",
    windows: { msix: ["Microsoft.WindowsAlarms_8wekyb3d8bbwe"] },
    android: ["com.google.android.deskclock"],
    source: "curated",
    reviewed: "2026-11-24"
  },
  {
    id: "Microsoft.FileExplorer",
    name: "File Explorer",
    windows: { exe: ["explorer.exe"], aumid: ["Microsoft.Windows.Explorer"] },
    android: ["com.google.android.apps.nbu.files", "com.android.documentsui"],
    source: "curated",
    reviewed: "2026-11-24"
  },

  // From the legacy Sapphire exe↔package list (corrected and verified)
  {
    id: "Amazon.Kindle",
    name: "Amazon Kindle",
    windows: { exe: ["kindle.exe"] },
    android: ["com.amazon.kindle"],
    xref: { winget: ["Amazon.Kindle"] },
    source: "legacy-sapphire",
    reviewed: "2026-11-25"
  },
  {
    id: "UCWeb.UCBrowser",
    name: "UC Browser",
    windows: { exe: ["ucbrowser.exe"] },
    android: ["com.UCMobile.intl", "com.uc.browser"],
    source: "legacy-sapphire",
    reviewed: "2026-11-25"
  },
  {
    id: "Instagram.Instagram",
    name: "Instagram",
    windows: { exe: ["instagram.exe"] },
    android: ["com.instagram.android"],
    source: "legacy-sapphire",
    reviewed: "2026-11-25"
  },
  {
    id: "XCorp.X",
    name: "X (Twitter)",
    windows: { exe: ["twitter.exe"] },
    android: ["com.twitter.android"],
    source: "legacy-sapphire",
    reviewed: "2026-11-25"
  },
  {
    id: "Microsoft.Microsoft365",
    name: "Microsoft 365 (Office)",
    windows: { exe: ["office.exe"] },
    android: ["com.microsoft.office.officehubrow", "com.microsoft.office.officehub"],
    source: "legacy-sapphire",
    reviewed: "2026-11-25"
  },
  {
    id: "Hulu.Hulu",
    name: "Hulu",
    windows: { exe: ["hulu.exe"] },
    android: ["com.hulu.plus"],
    source: "legacy-sapphire",
    reviewed: "2026-11-25"
  },
  {
    id: "Bandcamp.Bandcamp",
    name: "Bandcamp",
    windows: { exe: ["bandcamp.exe"] },
    android: ["com.bandcamp.android"],
    source: "legacy-sapphire",
    reviewed: "2026-11-25"
  },

  // Scoop shortcut names × Lawnicons appfilter names, accepted in review
  {
    id: "amir1376.ABDownloadManager",
    name: "AB Download Manager",
    windows: { exe: ["abdownloadmanager.exe"] },
    android: ["com.abdownloadmanager"],
    xref: { winget: ["amir1376.ABDownloadManager"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "ToEverything.AFFiNE",
    name: "AFFiNE",
    windows: { exe: ["affine.exe"] },
    android: ["app.affine.pro"],
    xref: { winget: ["ToEverything.AFFiNE"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "FinalWire.AIDA64",
    name: "AIDA64",
    windows: { exe: ["aida64.exe"] },
    android: ["com.finalwire.aida64"],
    xref: { winget: ["FinalWire.AIDA64.Extreme", "FinalWire.AIDA64.Engineer", "FinalWire.AIDA64.Business"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "AIMP.AIMP",
    name: "AIMP",
    windows: { exe: ["aimp.exe"] },
    android: ["com.aimp.player"],
    xref: { winget: ["AIMP.AIMP"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "AirDroid.AirDroid",
    name: "AirDroid",
    windows: { exe: ["airdroid.exe"] },
    android: ["com.sand.airdroid"],
    xref: { winget: ["AirDroid.AirDroid"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Anxcye.AnxReader",
    name: "Anx Reader",
    windows: { exe: ["anx_reader.exe"] },
    android: ["com.anxcye.anx_reader"],
    xref: { winget: ["Anxcye.AnxReader"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "MintplexLabs.AnythingLLM",
    name: "AnythingLLM",
    windows: { exe: ["anythingllm.exe"] },
    android: ["com.anythingllm"],
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "AnyAssociation.Anytype",
    name: "Anytype",
    windows: { exe: ["anytype.exe"] },
    android: ["io.anytype.app"],
    xref: { winget: ["AnyAssociation.Anytype"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "RadolynLabs.AyuGram",
    name: "AyuGram",
    windows: { exe: ["ayugram.exe"] },
    android: ["com.radolyn.ayugram"],
    xref: { winget: ["RadolynLabs.AyuGramDesktop"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "37signals.Basecamp",
    name: "Basecamp",
    windows: { exe: ["basecamp 3.exe"] },
    android: ["com.basecamp.bc3"],
    xref: { winget: ["37signals.Basecamp"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Beeper.Beeper",
    name: "Beeper",
    windows: { exe: ["beeper.exe"] },
    android: ["com.beeper.android"],
    xref: { winget: ["Beeper.Beeper"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "BinanceTech.Binance",
    name: "Binance",
    windows: { exe: ["binance.exe"] },
    android: ["com.binance.dev", "com.binance.us"],
    xref: { winget: ["BinanceTech.Binance"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "CakeWallet.CakeWallet",
    name: "Cake Wallet",
    windows: { exe: ["cakewallet.exe"] },
    android: ["com.cakewallet.cake_wallet"],
    xref: { winget: ["CakeWallet.CakeWallet"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Celestia.Celestia",
    name: "Celestia",
    windows: { exe: ["celestia.exe"] },
    android: ["space.celestia.mobilecelestia"],
    xref: { winget: ["Celestia.Celestia"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Cemu.Cemu",
    name: "Cemu",
    windows: { exe: ["cemu.exe"] },
    android: ["info.cemu.cemu"],
    xref: { winget: ["Cemu.Cemu"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Cisco.Webex",
    name: "Webex",
    windows: { exe: ["ciscocollabhost.exe"] },
    android: ["com.cisco.wx2.android"],
    xref: { winget: ["Cisco.Webex"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "CPUID.CPU-Z",
    name: "CPU-Z",
    windows: { exe: ["cpuz_x64.exe", "cpuz_x32.exe", "cpuz_arm64.exe"] },
    android: ["com.cpuid.cpu_z"],
    xref: { winget: ["CPUID.CPU-Z"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Cryptomator.Cryptomator",
    name: "Cryptomator",
    windows: { exe: ["cryptomator.exe"] },
    android: ["org.cryptomator", "org.cryptomator.lite"],
    xref: { winget: ["Cryptomator.Cryptomator"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "DeltaChat.DeltaChat",
    name: "Delta Chat",
    windows: { exe: ["deltachat.exe"] },
    android: ["chat.delta", "com.b44t.messenger"],
    xref: { winget: ["DeltaChat.DeltaChat"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "dev47apps.DroidCam",
    name: "DroidCam",
    windows: { exe: ["droidcamapp.exe"] },
    android: ["com.dev47apps.droidcam"],
    xref: { winget: ["dev47apps.DroidCam"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "ElectronCash.ElectronCash",
    name: "Electron Cash",
    windows: { exe: ["electron-cash.exe"] },
    android: ["org.electroncash.wallet"],
    xref: { winget: ["ElectronCash.ElectronCash"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Electrum.Electrum",
    name: "Electrum",
    windows: { exe: ["electrum.exe"] },
    android: ["org.electrum.electrum"],
    xref: { winget: ["Electrum.Electrum"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Element.Element",
    name: "Element",
    windows: { exe: ["element.exe"] },
    android: ["im.vector.app"],
    xref: { winget: ["Element.Element"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "GNU.Emacs",
    name: "GNU Emacs",
    windows: { exe: ["runemacs.exe"] },
    android: ["org.gnu.emacs"],
    xref: { winget: ["GNU.Emacs"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Sinew.Enpass",
    name: "Enpass",
    windows: { exe: ["enpass.exe"] },
    android: ["io.enpass.app"],
    xref: { winget: ["Sinew.Enpass"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Ente.Photos",
    name: "Ente Photos",
    windows: { exe: ["ente.exe"] },
    android: ["io.ente.photos"],
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "SoftDeluxe.FreeDownloadManager",
    name: "Free Download Manager",
    windows: { exe: ["fdm.exe"] },
    android: ["org.freedownloadmanager.fdm"],
    xref: { winget: ["SoftDeluxe.FreeDownloadManager"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "chen08209.FlClash",
    name: "FlClash",
    windows: { exe: ["flclash.exe"] },
    android: ["com.follow.clash"],
    xref: { winget: ["chen08209.FlClash"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "SunJiao.FlutRenamer",
    name: "Flut Renamer",
    windows: { exe: ["flut-renamer.exe"] },
    android: ["net.sunjiao.renamer"],
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "flux.flux",
    name: "f.lux",
    windows: { exe: ["flux.exe"] },
    android: ["com.justgetflux.flux"],
    xref: { winget: ["flux.flux"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "RSSNext.Folo",
    name: "Folo",
    windows: { exe: ["folo.exe"] },
    android: ["is.follow"],
    xref: { winget: ["RSSNext.Folo"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "FrostWire.FrostWire",
    name: "FrostWire",
    windows: { exe: ["frostwire.exe"] },
    android: ["com.frostwire.android"],
    xref: { winget: ["FrostWire.FrostWire"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "PrimateLabs.Geekbench",
    name: "Geekbench",
    windows: { exe: ["geekbench_gui.exe"] },
    android: ["com.primatelabs.geekbench6"],
    xref: { winget: ["PrimateLabs.Geekbench.6"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "GeoGebra.GeoGebra",
    name: "GeoGebra",
    windows: { exe: ["geogebra.exe", "geogebracalculator.exe"] },
    android: ["org.geogebra.android.calculator.suite"],
    xref: { winget: ["GeoGebra.Classic", "GeoGebra.CalculatorSuite"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "GodotEngine.GodotEngine",
    name: "Godot Engine",
    windows: { exe: ["godot.exe"] },
    android: ["org.godotengine.editor.v4", "org.godotengine.editor.v3"],
    xref: { winget: ["GodotEngine.GodotEngine"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "monkeyWie.Gopeed",
    name: "Gopeed",
    windows: { exe: ["gopeed.exe"] },
    android: ["com.gopeed"],
    xref: { winget: ["monkeyWie.Gopeed"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "alexmercerind.Harmonoid",
    name: "Harmonoid",
    windows: { exe: ["harmonoid.exe"] },
    android: ["com.alexmercerind.harmonoid"],
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Hiddify.Hiddify",
    name: "Hiddify",
    windows: { exe: ["hiddify.exe"] },
    android: ["app.hiddify.com"],
    xref: { winget: ["Hiddify.Next"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "HTTPToolKit.HTTPToolKit",
    name: "HTTP Toolkit",
    windows: { exe: ["http toolkit.exe"] },
    android: ["tech.httptoolkit.android.v1"],
    xref: { winget: ["HTTPToolKit.HTTPToolKit"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "I2P.I2P",
    name: "I2P",
    windows: { exe: ["i2p.exe"] },
    android: ["net.i2p.android"],
    xref: { winget: ["i2p.I2PEasyInstallBundle"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "PurpleI2P.i2pd",
    name: "i2pd",
    windows: { exe: ["i2pd.exe"] },
    android: ["org.purplei2p.i2pd"],
    xref: { winget: ["PurpleI2P.i2pd"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "SFLinux.Jami",
    name: "Jami",
    windows: { exe: ["jami.exe"] },
    android: ["cx.ring"],
    xref: { winget: ["SFLinux.Jami"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Jitsi.Meet",
    name: "Jitsi Meet",
    windows: { exe: ["jitsi meet.exe"] },
    android: ["org.jitsi.meet"],
    xref: { winget: ["Jitsi.Meet"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "KDE.KDEConnect",
    name: "KDE Connect",
    windows: { exe: ["kdeconnect-app.exe"] },
    android: ["org.kde.kdeconnect_tp"],
    xref: { winget: ["KDE.KDEConnect"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "KDE.Kid3",
    name: "Kid3",
    windows: { exe: ["kid3.exe"] },
    android: ["net.sourceforge.kid3"],
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Kiwix.Kiwix",
    name: "Kiwix",
    windows: { exe: ["kiwix-desktop.exe"] },
    android: ["org.kiwix.kiwixmobile"],
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "XBMCFoundation.Kodi",
    name: "Kodi",
    windows: { exe: ["kodi.exe"] },
    android: ["org.xbmc.kodi"],
    xref: { winget: ["XBMCFoundation.Kodi"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "skyjake.Lagrange",
    name: "Lagrange",
    windows: { exe: ["lagrange.exe"] },
    android: ["fi.skyjake.lagrange"],
    xref: { winget: ["skyjake.Lagrange"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "SkyArc.LANDrop",
    name: "LANDrop",
    windows: { exe: ["landrop.exe"] },
    android: ["app.landrop.landrop_flutter"],
    xref: { winget: ["SkyArc.LANDrop"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "LBRY.LBRY",
    name: "LBRY",
    windows: { exe: ["lbry.exe"] },
    android: ["io.lbry.browser"],
    xref: { winget: ["LBRY.LBRY"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "BelledonneCommunications.Linphone",
    name: "Linphone",
    windows: { exe: ["linphone.exe"] },
    android: ["org.linphone"],
    xref: { winget: ["BelledonneCommunications.Linphone"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Mattermost.Mattermost",
    name: "Mattermost",
    windows: { exe: ["mattermost.exe"] },
    android: ["com.mattermost.rn"],
    xref: { winget: ["Mattermost.MattermostDesktop"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "MediaArea.MediaInfo",
    name: "MediaInfo",
    windows: { exe: ["mediainfo.exe"] },
    android: ["net.mediaarea.mediainfo"],
    xref: { winget: ["MediaArea.MediaInfo.GUI"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "dongdongbh.Mindwtr",
    name: "Mindwtr",
    windows: { exe: ["mindwtr.exe"] },
    android: ["tech.dongdongbh.mindwtr"],
    xref: { winget: ["dongdongbh.Mindwtr"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "MoonlightGameStreamingProject.Moonlight",
    name: "Moonlight",
    windows: { exe: ["moonlight.exe"] },
    android: ["com.limelight"],
    xref: { winget: ["MoonlightGameStreamingProject.Moonlight"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Artifex.MuPDF",
    name: "MuPDF",
    windows: { exe: ["mupdf.exe", "mupdf-gl.exe"] },
    android: ["com.artifex.mupdfdemo"],
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "namidaco.Namida",
    name: "Namida",
    windows: { exe: ["namida.exe"] },
    android: ["com.msob7y.namida"],
    xref: { winget: ["namidaco.Namida"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Netbird.Netbird",
    name: "NetBird",
    windows: { exe: ["netbird-ui.exe"] },
    android: ["io.netbird.client"],
    xref: { winget: ["Netbird.Netbird"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Nextcloud.Nextcloud",
    name: "Nextcloud",
    windows: { exe: ["nextcloud.exe"] },
    android: ["com.nextcloud.client"],
    xref: { winget: ["Nextcloud.NextcloudDesktop"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "NordSecurity.NordPass",
    name: "NordPass",
    windows: { exe: ["nordpass.exe"] },
    android: ["com.nordpass.android.app.password.manager"],
    xref: { winget: ["NordSecurity.NordPass"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Streetwriters.Notesnook",
    name: "Notesnook",
    windows: { exe: ["notesnook.exe"] },
    android: ["com.streetwriters.notesnook"],
    xref: { winget: ["Streetwriters.Notesnook"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "OnionShare.OnionShare",
    name: "OnionShare",
    windows: { exe: ["onionshare.exe"] },
    android: ["org.onionshare.android"],
    xref: { winget: ["OnionShare.OnionShare"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "ownCloud.ownCloud",
    name: "ownCloud",
    windows: { exe: ["owncloud.exe"] },
    android: ["com.owncloud.android"],
    xref: { winget: ["ownCloud.ownCloudDesktop"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Proton.ProtonMail",
    name: "Proton Mail",
    windows: { exe: ["proton mail.exe"] },
    android: ["ch.protonmail.android"],
    xref: { winget: ["Proton.ProtonMail"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Proton.ProtonAuthenticator",
    name: "Proton Authenticator",
    windows: { exe: ["proton-authenticator.exe"] },
    android: ["proton.android.authenticator"],
    xref: { winget: ["Proton.ProtonAuthenticator"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Proton.ProtonDrive",
    name: "Proton Drive",
    windows: { exe: ["protondrive.exe"] },
    android: ["me.proton.android.drive"],
    xref: { winget: ["Proton.ProtonDrive"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Proton.ProtonPass",
    name: "Proton Pass",
    windows: { exe: ["protonpass.exe"] },
    android: ["proton.android.pass"],
    xref: { winget: ["Proton.ProtonPass"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "wanghongenpin.ProxyPin",
    name: "ProxyPin",
    windows: { exe: ["proxypin.exe"] },
    android: ["com.network.proxy"],
    xref: { winget: ["wanghongenpin.ProxyPin"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Reqable.Reqable",
    name: "Reqable",
    windows: { exe: ["reqable.exe"] },
    android: ["com.reqable.android"],
    xref: { winget: ["Reqable.Reqable"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Libretro.RetroArch",
    name: "RetroArch",
    windows: { exe: ["retroarch.exe"] },
    android: ["com.retroarch", "com.retroarch.ra32"],
    xref: { winget: ["Libretro.RetroArch"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "RocketChat.RocketChat",
    name: "Rocket.Chat",
    windows: { exe: ["rocket.chat.exe"] },
    android: ["chat.rocket.android"],
    xref: { winget: ["RocketChat.RocketChat"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "RustDesk.RustDesk",
    name: "RustDesk",
    windows: { exe: ["rustdesk.exe"] },
    android: ["com.carriez.flutter_hbb"],
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "adil192.Saber",
    name: "Saber",
    windows: { exe: ["saber.exe"] },
    android: ["com.adilhanney.saber"],
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "lollipopkit.serverbox",
    name: "ServerBox",
    windows: { exe: ["serverbox.exe"] },
    android: ["tech.lolli.toolbox"],
    xref: { winget: ["lollipopkit.serverbox"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Shadowsocks.Shadowsocks",
    name: "Shadowsocks",
    windows: { exe: ["shadowsocks.exe"] },
    android: ["com.github.shadowsocks"],
    xref: { winget: ["shadowsocks.shadowsocks-windows"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Automattic.Simplenote",
    name: "Simplenote",
    windows: { exe: ["simplenote.exe"] },
    android: ["com.automattic.simplenote"],
    xref: { winget: ["Automattic.Simplenote"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "KRTirtho.Spotube",
    name: "Spotube",
    windows: { exe: ["spotube.exe"] },
    android: ["oss.krtirtho.spotube"],
    xref: { winget: ["KRTirtho.Spotube"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "StandardNotes.StandardNotes",
    name: "Standard Notes",
    windows: { exe: ["standard notes.exe"] },
    android: ["com.standardnotes"],
    xref: { winget: ["StandardNotes.StandardNotes"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Stellarium.Stellarium",
    name: "Stellarium",
    windows: { exe: ["stellarium.exe"] },
    android: ["com.noctuasoftware.stellarium_free"],
    xref: { winget: ["Stellarium.Stellarium"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Elgato.StreamDeck",
    name: "Stream Deck",
    windows: { exe: ["streamdeck.exe"] },
    android: ["com.corsair.android.streamdeck"],
    xref: { winget: ["Elgato.StreamDeck"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Stremio.Stremio",
    name: "Stremio",
    windows: { exe: ["stremio.exe"] },
    android: ["com.stremio.one"],
    xref: { winget: ["Stremio.Stremio"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "JohannesMillan.superProductivity",
    name: "Super Productivity",
    windows: { exe: ["super productivity.exe"] },
    android: ["com.superproductivity.superproductivity"],
    xref: { winget: ["JohannesMillan.superProductivity"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Martchus.syncthingtray",
    name: "Syncthing Tray",
    windows: { exe: ["syncthingtray.exe"] },
    android: ["io.github.martchus.syncthingtray"],
    xref: { winget: ["Martchus.syncthingtray"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Tailscale.Tailscale",
    name: "Tailscale",
    windows: { exe: ["tailscale-ipn.exe"] },
    android: ["com.tailscale.ipn"],
    xref: { winget: ["Tailscale.Tailscale"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "TeamViewer.TeamViewer.QuickSupport",
    name: "TeamViewer QuickSupport",
    variantOf: "TeamViewer.TeamViewer",
    windows: { exe: ["teamviewerqs.exe"] },
    android: ["com.teamviewer.quicksupport.market"],
    xref: { winget: ["TeamViewer.TeamViewer.QuickSupport"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Alex313031.Thorium",
    name: "Thorium",
    windows: { exe: ["thorium.exe"] },
    android: ["org.chromium.thorium"],
    xref: { winget: ["Alex313031.Thorium"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Threema.Threema",
    name: "Threema",
    windows: { exe: ["threema-web.exe"] },
    android: ["ch.threema.app"],
    xref: { winget: ["Threema.Threema"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "TIDALMusicAS.TIDAL",
    name: "TIDAL",
    windows: { exe: ["tidal.exe"] },
    android: ["com.aspiro.tidal"],
    xref: { winget: ["TIDALMusicAS.TIDAL"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Ghisler.TotalCommander",
    name: "Total Commander",
    windows: { exe: ["totalcmd64.exe", "totalcmd.exe"] },
    android: ["com.ghisler.android.TotalCommander"],
    xref: { winget: ["Ghisler.TotalCommander"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Vysor.Vysor",
    name: "Vysor",
    windows: { exe: ["vysor.exe"] },
    android: ["com.koushikdutta.vysor"],
    xref: { winget: ["Vysor.Vysor"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Waterfox.Waterfox",
    name: "Waterfox",
    windows: { exe: ["waterfox.exe"] },
    android: ["net.waterfox.android.release"],
    xref: { winget: ["Waterfox.Waterfox"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "wire.wire",
    name: "Wire",
    windows: { exe: ["wire.exe"] },
    android: ["com.wire"],
    xref: { winget: ["wire.wire"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  },
  {
    id: "Zulip.Zulip",
    name: "Zulip",
    windows: { exe: ["zulip.exe"] },
    android: ["com.zulipmobile"],
    xref: { winget: ["Zulip.Zulip"] },
    source: "scoop-lawnicons",
    reviewed: "2026-11-25"
  }
];

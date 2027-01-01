export const COACH_CSS = `
.cp h2{margin:0 0 4px;font-size:22px}
.cp-sub{margin:0 0 12px;color:var(--muted);font-size:13.5px}
.cp ul{list-style:none;margin:0;padding:0;border:1px solid var(--border);border-radius:var(--radius);background:var(--surface)}
.cp-run{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:10px 14px;border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);margin-bottom:16px;position:relative;overflow:hidden}
.cp-run p{margin:0;flex:1 1 200px;min-width:0;overflow-wrap:anywhere}
.cp-run .den-btn{flex:none}
.cp-bad{color:var(--bad)}
.cp-im::first-letter{text-transform:uppercase}
.cp-bar{flex-basis:calc(100% + 28px);height:4px;background:var(--sunken);margin:0 -14px -10px}
.cp-bar i{display:block;height:100%;background:var(--accent-fill,var(--accent))}
.cp-s{margin:0 0 20px}
.cp-s h3{margin:0 0 8px;font:600 12px var(--mono,monospace);text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.cp-s h3 span{color:var(--text);margin-left:6px}
.cp-f{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px}
.cp-f+.cp-f{border-top:1px solid var(--border)}
.cp-ft{min-width:0;flex:1}
.cp-ft p{margin:2px 0}
.cp-ft small{color:var(--muted);overflow-wrap:anywhere}
.cp-im{color:var(--ok)}
.cp-im.cp-worse{color:var(--warn)}
.cp-fb{display:flex;gap:8px;flex:none;align-items:center}
.cp-fb .den-btn{min-height:36px}
.cp-narrow{display:none}
.cp-said{color:var(--ok)}
.cp-said[data-told]{white-space:nowrap}
.cp-clear{margin:0 0 20px}
.cp-early{padding:12px 14px;overflow-wrap:anywhere}
.cp-early+.cp-early{border-top:1px solid var(--border)}
.cp-n{border:1px solid var(--border);border-radius:var(--radius);background:var(--surface);padding:0 14px}
.cp-n summary{cursor:pointer;font-weight:600;padding:12px 0;min-height:20px}
.cp-f .co-fail p{margin:2px 0}
.cp-f .co-lines{margin:4px 0;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius);font:12.5px var(--mono,monospace);color:var(--text);white-space:pre-wrap;overflow-wrap:anywhere}
.cp-views{margin:0 0 16px}
.cp-pick{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 6px}
.cp-pick .den-btn,.cp-pick select{min-height:44px;min-width:44px}
.cp-pick select{padding:0 10px;border:1px solid var(--border);border-radius:var(--radius-button,6px);background:var(--raised,var(--surface));color:var(--text);font:inherit}
.cp-pick label{display:flex;align-items:center;gap:6px;min-width:0}
.cp-pick select{max-width:100%;min-width:0;text-overflow:ellipsis}
.cp-ms{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:1px;margin:0;border:1px solid var(--border);border-radius:var(--radius);background:var(--border);overflow:hidden}
.cp-ms>div{background:var(--surface);padding:10px 14px}
.cp-ms dt{color:var(--muted);font-size:13px}
.cp-ms dd{margin:0;color:var(--muted);font-size:12.5px}
.cp-ms b{display:block;color:var(--text);font-size:20px}
.cp-t{width:100%;border-collapse:collapse;border:1px solid var(--border);background:var(--surface)}
.cp-t th,.cp-t td{padding:8px 10px;text-align:left;border-top:1px solid var(--border);overflow-wrap:anywhere}
.cp-t th button{display:block;min-height:44px;padding:0;border:0;background:none;color:var(--link,var(--accent-text));font:inherit;text-align:left;cursor:pointer;overflow-wrap:anywhere}
.cp-t small{color:var(--muted);font-weight:400}
.cp-t td,.cp-t thead th+th{text-align:right}
.cp-t th button{text-decoration:underline;text-underline-offset:.2em}
@media (max-width:640px){
.cp-pick label{flex:1 1 100%}
.cp-pick select{flex:1}
.cp-ms{grid-template-columns:1fr}
.cp-ms>div{display:grid;grid-template-columns:1fr auto;column-gap:12px;align-content:start}
.cp-ms dt{grid-area:1/1;color:var(--text);font-size:14px}
.cp-ms dd{grid-column:1/-1}
.cp-ms dt+dd{grid-area:1/2;text-align:right}
.cp-ms dt+dd b{font-size:16px}
.cp-t,.cp-t tbody,.cp-t tr,.cp-t th,.cp-t td{display:block}
.cp-t thead{display:none}
.cp-t tr{padding:6px 0;border-top:1px solid var(--border)}
.cp-t th,.cp-t td{border:0;padding:2px 12px}
.cp-t td{display:flex;justify-content:space-between;gap:12px}
.cp-t td::before{content:attr(data-label);color:var(--muted)}
.cp-f{flex-direction:column;align-items:stretch}
.cp-fb{justify-content:flex-end}
.cp-fb:has([data-act=start]){flex-wrap:wrap}
.cp-fb:has([data-act=start]) .den-btn{max-width:100%;white-space:normal;overflow-wrap:anywhere}
.cp-said[data-told]{white-space:normal}
.cp-wide{display:none}
.cp-narrow{display:inline}
.cp-fb{gap:6px}
.cp-fb .den-btn{min-height:44px;min-width:44px;padding-inline:10px}
.cp-run .den-btn{min-height:44px}
.cp-said .co-link{min-height:44px;min-width:44px}
.cp-f .co-fail .co-link{display:flex;width:fit-content;align-items:center;min-height:44px;min-width:44px}
}
`;

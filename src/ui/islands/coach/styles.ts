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
@media (max-width:640px){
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

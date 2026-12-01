/** Shape of Steam's GCPD scoreboard cells (as read by the open-source Leetify uploader). */
export function cell(opts: { map: string; time: string; url?: string }) {
  return `<tr><td class="val_left"><table class="csgo_scoreboard_inner_left"><tbody>
    <tr><td>${opts.map}</td></tr>
    <tr><td>${opts.time}</td></tr>
    <tr><td>Wait Time: 00:12</td></tr>
    <tr><td>Match Duration: 39:05</td></tr>
    ${opts.url ? `<tr><td class="csgo_scoreboard_btn_gotv"><a href="${opts.url}">Download GOTV Replay</a></td></tr>` : ""}
  </tbody></table></td><td><table class="csgo_scoreboard_inner_right"><tr><td><a href="https://steamcommunity.com/profiles/76561198000000001">x</a></td></tr></table></td></tr>`;
}

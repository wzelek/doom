// HUD end-screens, message feed, roster and scoreboard drawing (P3 #15 split,
// module 1 of 4). Pure drawing: reads Game state, paints through the Renderer;
// no world mutation. Type-only imports keep the game<->screens cycle out of
// the runtime graph (same pattern as touch.ts).
import type { Game, RemotePlayer } from './game.js';
import type { Renderer } from './renderer.js';
import { RENDER_W, RENDER_H, MODE_DM, MODE_NAMES, FRAG_LIMIT,
  ENTITY_DYING } from './types.js';
import { CHAPTERS } from './story.js';

// Death / victory / game-over / host-lost overlays. `spec` is the deathmatch
// spectate target (computed by the camera code in Game.render).
export function drawEndScreens(g: Game, r: Renderer, spec: RemotePlayer | null) {
  if (g.deathScreen) {
    // Dark red wash over the whole screen
    r.drawTint('rgba(60,0,0,0.55)');
    r.drawTint('rgba(0,0,0,0.30)');
    const t1 = 'YOU DIED';
    r.drawTextShadow((RENDER_W - r.textWidth(t1, 6)) / 2, RENDER_H / 2 - 60, t1, 0xff3030e0, 6);
    if (g.mpActive) {
      if (spec) {
        const ts = 'SPECTATING ' + spec.name.toUpperCase();
        r.drawTextShadow((RENDER_W - r.textWidth(ts, 2)) / 2, RENDER_H / 2 - 34, ts,
          0xff40e0e0, 2);
      }
      if (g.killerName) {
        const tk = 'FRAGGED BY ' + g.killerName;
        r.drawTextShadow((RENDER_W - r.textWidth(tk, 2)) / 2, RENDER_H / 2 - 18, tk, 0xffff8040, 2);
      }
      const secs = Math.max(0, Math.ceil(g.respawnTimer));
      const t2 = 'RESPAWNING IN ' + secs + '  (' + (g.touchDevice ? 'TAP' : 'R') + ' = NOW)';
      r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 + 8, t2, 0xffe8e8e8, 2);
      const t3 = g.mpMode === MODE_DM
        ? 'FRAGS ' + g.player.frags + '/' + FRAG_LIMIT + '  DEATHS ' + g.player.deaths
        : 'KILLS ' + g.player.kills;
      r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 28, t3, 0xffd0d0d0, 2);
    } else {
      const t2 = (g.touchDevice ? 'TAP TO ' : 'PRESS R TO ') + 'RESTART';
      r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 + 8, t2, 0xffe8e8e8, 2);
      const mins = Math.floor(g.gameTime / 60), secs = Math.floor(g.gameTime % 60);
      const t3 = 'KILLS ' + g.player.kills + '  TIME ' + mins + ':' + String(secs).padStart(2, '0');
      r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 28, t3, 0xffd0d0d0, 2);
    }
  }

  if (g.victoryScreen) {
    r.drawTint('rgba(0,0,0,0.55)');
    const dm = g.mpActive && g.mpMode === MODE_DM;
    const campaign = g.story.active && !g.mpActive;
    const t1 = dm ? (g.winnerName + ' WINS!')
      : campaign ? (g.story.completed ? 'CAMPAIGN COMPLETE!' : 'CHAPTER CLEAR!')
      : 'LEVEL CLEAR!';
    const s1 = dm ? 4 : 6;
    r.drawTextShadow((RENDER_W - r.textWidth(t1, s1)) / 2, RENDER_H / 2 - 64, t1,
      dm ? 0xffff8040 : campaign ? 0xffffd040 : 0xff50e050, s1);
    const mins = Math.floor(g.gameTime / 60), secs = Math.floor(g.gameTime % 60);
    const t2 = 'TIME ' + mins + ':' + String(secs).padStart(2, '0');
    r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 - 16, t2, 0xffe8e8e8, 2);
    const pl = g.player;
    let t3: string;
    if (dm) {
      t3 = 'FRAGS ' + pl.frags + '  DEATHS ' + pl.deaths;
    } else {
      const acc = pl.shotsFired > 0 ? Math.min(100, Math.round(pl.shotsHit * 100 / pl.shotsFired)) : 100;
      t3 = (campaign ? 'TOTAL KILLS ' + g.story.totalKills
        : (pl.totalEnemies > 0 ? 'KILLS ' + pl.kills + '/' + pl.totalEnemies : 'KILLS ' + pl.kills))
        + '  ACC ' + acc + '%';
    }
    r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 8, t3, 0xffe8e8e8, 2);
    let t4: string;
    if (dm && g.mpActive) {
      // round-end vote row (P1 #9): tap/click an option to vote, tap or R
      // elsewhere starts the next round with the majority. The rects land on
      // g.voteRects for screenTap() hit-testing.
      const bw = 150, gap = 8, y0 = RENDER_H / 2 + 58;
      let x0 = (RENDER_W - (bw * 3 + gap * 2)) / 2;
      g.voteRects.length = 0;
      const cnt = [0, 0, 0];
      for (const pid of g.voteIds()) {
        const v = pid === g.myId ? g.myVote : (g.votes[pid] | 0);
        if (v >= 1 && v <= 3) cnt[v - 1]++;
      }
      for (let i = 0; i < 3; i++) {
        const mine = g.myVote === i + 1;
        const label = '[' + (i + 1) + '] ' + MODE_NAMES[i] + '  ' + cnt[i];
        r.drawTextShadow(x0 + (bw - r.textWidth(label, 1)) / 2, y0 + 8, label,
          mine ? 0xff50e050 : 0xffd0d0d0, 1);
        g.voteRects.push({ x: x0, y: y0, w: bw, h: 22, m: i + 1 });
        x0 += bw + gap;
      }
      t4 = g.touchDevice
        ? 'TAP A MODE TO VOTE — TAP ELSEWHERE TO START'
        : 'PICK 1-3 TO VOTE — R STARTS WITH MAJORITY';
    } else {
      t4 = g.mpActive
        ? (g.touchDevice ? 'TAP FOR NEW ROUND' : 'PRESS R FOR NEW ROUND')
        : campaign
        ? (g.touchDevice ? 'TAP TO PLAY CAMPAIGN AGAIN' : 'PRESS R TO PLAY CAMPAIGN AGAIN')
        : (g.touchDevice ? 'TAP TO PLAY AGAIN' : 'PRESS R TO PLAY AGAIN');
    }
    r.drawTextShadow((RENDER_W - r.textWidth(t4, 2)) / 2, RENDER_H / 2 + 36, t4, 0xffd0d0d0, 2);
  }

  if (g.gameOverScreen) {
    r.drawTint('rgba(20,0,0,0.70)');
    const t1 = 'GAME OVER';
    r.drawTextShadow((RENDER_W - r.textWidth(t1, 6)) / 2, RENDER_H / 2 - 64, t1, 0xff3030e0, 6);
    const t2 = 'THE HORDE OVERRAN YOU — WAVE ' + Math.max(1, g.wave) + ' REACHED';
    r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 - 16, t2, 0xffe8e8e8, 2);
    const t3 = 'KILLS ' + g.player.kills;
    r.drawTextShadow((RENDER_W - r.textWidth(t3, 2)) / 2, RENDER_H / 2 + 8, t3, 0xffd0d0d0, 2);
    const t4 = g.touchDevice ? 'TAP FOR A NEW RUN' : 'PRESS R FOR A NEW RUN';
    r.drawTextShadow((RENDER_W - r.textWidth(t4, 2)) / 2, RENDER_H / 2 + 36, t4, 0xffd0d0d0, 2);
  }

  if (g.hostLost) {
    // clear explanation instead of a silently frozen game (P1: host migration)
    r.drawTint('rgba(10,0,24,0.82)');
    const t1 = 'HOST DISCONNECTED';
    r.drawTextShadow((RENDER_W - r.textWidth(t1, 5)) / 2, RENDER_H / 2 - 48, t1, 0xffff5040, 5);
    const t2 = 'RETURNING TO MENU...';
    r.drawTextShadow((RENDER_W - r.textWidth(t2, 2)) / 2, RENDER_H / 2 + 8, t2, 0xffe8e8e8, 2);
  }
}

// Single-player campaign HUD: chapter title, current goal + progress and a
// wide boss health bar when a campaign boss is alive.
export function drawStoryHud(g: Game, r: Renderer) {
  const s = g.story;
  r.storyBottom = 0;
  if (!s.active || g.mpActive) return;
  const ch = CHAPTERS[s.chapter];
  if (!ch) return;
  const title = 'CHAPTER ' + (s.chapter + 1) + '/' + CHAPTERS.length + ': ' + ch.title;
  const tw = r.textWidth(title, 2);
  // Portrait phones stack the left HP column below the story plates (game
  // .ts); landscape keeps them at the top, but a narrow landscape drops
  // them below the HP column when the centred title would run into it.
  const port = g.touchDevice && RENDER_W < 480;
  let top = 3;
  if (!port) {
    const x0 = (RENDER_W - tw) / 2 - 5;
    const hpRight = 10 + r.textWidth('HP ' + Math.max(0, Math.ceil(g.player.health)), 4) + 12;
    if (x0 < hpRight + 6) top = 48;
  }
  r.drawPlate((RENDER_W - tw) / 2 - 5, top, tw + 10, 15);
  r.drawTextShadow((RENDER_W - tw) / 2, top + 4, title, 0xffffe060, 2);

  let line = '';
  let frac = -1;
  if (s.phase === 'goal') {
    const goal = ch.goals[s.goal];
    if (goal) {
      line = 'OBJECTIVE: ' + goal.label;
      if (goal.kind === 'survive') {
        const amt = goal.amount ?? 30;
        frac = Math.min(1, s.progress / amt);
        line += '  ' + Math.min(amt, Math.floor(s.progress)) + '/' + amt + 's';
      } else if (goal.kind === 'kill') {
        const amt = goal.amount ?? 10;
        frac = Math.min(1, s.progress / amt);
        line += '  ' + Math.min(amt, s.progress) + '/' + amt;
      }
    }
  } else if (s.phase === 'intro') line = 'GET READY...';
  else if (s.phase === 'outro') line = 'CHAPTER COMPLETE';

  if (line) {
    // Portrait phones are narrow: wrap long objective labels at a word
    // boundary instead of letting them clip off both screen edges.
    const maxW = RENDER_W - 16;
    let lines = [line];
    if (r.textWidth(line, 2) > maxW) {
      const mid = Math.round(line.length / 2);
      let i = line.indexOf(' ', mid);
      if (i < 1) i = line.lastIndexOf(' ', mid);
      if (i > 0) lines = [line.slice(0, i), line.slice(i + 1)];
    }
    lines.forEach((ln, k) => {
      const lw = r.textWidth(ln, 2);
      const ly = top + 18 + k * 16;
      r.drawPlate((RENDER_W - lw) / 2 - 4, ly, lw + 8, 13);
      r.drawTextShadow((RENDER_W - lw) / 2, ly + 3, ln, 0xffe8e8e8, 2);
    });
    r.storyBottom = top + 18 + lines.length * 16;
    if (frac >= 0) {
      const bw = Math.min(160, RENDER_W - 32), bx = (RENDER_W - bw) / 2,
        by = r.storyBottom + 3;
      r.ctx.fillStyle = 'rgba(10,14,20,0.75)';
      r.ctx.fillRect(bx - 1, by - 1, bw + 2, 6);
      r.ctx.fillStyle = 'rgba(255,210,64,0.95)';
      r.ctx.fillRect(bx, by, Math.round(bw * Math.max(0, Math.min(1, frac))), 4);
      r.storyBottom = by + 6;
    }
  } else {
    r.storyBottom = top + 15;
  }

  // Boss health bar (named + wide)
  if (s.bossSlot >= 0) {
    const b = g.enemies[s.bossSlot];
    if (b && b.inPlay && b.state < ENTITY_DYING) {
      const goal = s.phase === 'goal' ? ch.goals[s.goal] : null;
      const name = goal?.bossName ?? 'BOSS';
      const nw = r.textWidth(name, 2);
      const by = r.storyBottom > 0 ? r.storyBottom + 8 : 52;
      r.drawTextShadow((RENDER_W - nw) / 2, by, name, 0xffff6040, 2);
      const bw = 220, bx = (RENDER_W - bw) / 2, barY = by + 16;
      r.ctx.fillStyle = 'rgba(8,4,4,0.80)';
      r.ctx.fillRect(bx - 1, barY - 1, bw + 2, 9);
      const bf = Math.max(0, Math.min(1, b.health / Math.max(1, b.maxHealth)));
      r.ctx.fillStyle = 'rgba(232,64,48,0.96)';
      r.ctx.fillRect(bx, barY, Math.round(bw * bf), 7);
    }
  }
}

// Recent event feed, top-left under the HP bar
export function drawMessages(g: Game, r: Renderer) {
  // Portrait phones stack the left column lower (rotate banner + story
  // plates), so the feed starts below the HUD column instead of on top of it.
  const port = g.touchDevice && RENDER_W < 480;
  let y = port ? r.hudColBottom + 12 : 88;
  for (const m of g.messages) {
    r.drawTextShadow(16, y, m.text, m.color, 2);
    y += 20;
  }
}

// Roster of everyone in the session (below the minimap, MP only):
// co-op shows HP, deathmatch shows the frag scoreboard.
export function drawPlayerList(g: Game, r: Renderer) {
  let y = 56;
  const dm = g.mpMode === MODE_DM;
  const row = (name: string, val: string | number, color: number) => {
    const t = name + ' ' + val;
    r.drawTextShadow(RENDER_W - 12 - r.textWidth(t, 2), y, t, color, 2);
    y += 14;
  };
  const self = g.player;
  row(g.myName, dm ? self.frags + 'f' : Math.max(0, Math.round(self.health)), 0xff40e0e0);
  for (const rm of g.remotes)
    row(rm.name, dm ? rm.frags + 'f' : Math.max(0, Math.round(rm.hp)),
      rm.alive ? 0xffe0c080 : 0xffb0b0b0);
}

// Full-screen scoreboard while Tab is held: everyone in the room, sorted by
// frags (DM) or kills/HP (co-op). Touch devices keep the corner roster.
export function drawScoreboard(g: Game, r: Renderer) {
  r.drawTint('rgba(4,6,12,0.78)');
  const dm = g.mpMode === MODE_DM;
  const title = dm ? 'SCOREBOARD' : 'ROSTER';
  r.drawTextShadow((RENDER_W - r.textWidth(title, 4)) / 2, 64, title, 0xffffd040, 4);

  interface Row { name: string; a: string; b: string; alive: boolean; me: boolean; v: number }
  const rows: Row[] = [];
  const self = g.player;
  rows.push({
    name: g.myName,
    a: dm ? self.frags + ' FRAGS' : Math.round(self.health) + ' HP',
    b: dm ? self.deaths + ' DEATHS' : self.kills + ' KILLS',
    alive: !g.deathScreen, me: true, v: dm ? self.frags : self.kills,
  });
  for (const rm of g.remotes) rows.push({
    name: rm.name,
    a: dm ? rm.frags + ' FRAGS' : Math.round(rm.hp) + ' HP',
    b: dm ? rm.deaths + ' DEATHS' : '',
    alive: rm.alive, me: false, v: dm ? rm.frags : Math.round(rm.hp),
  });
  rows.sort((x, y) => y.v - x.v);

  let y = 120;
  for (const row of rows) {
    const col = row.me ? 0xff40e0e0 : row.alive ? 0xffe8e8e8 : 0xff888888;
    const line = (row.me ? '> ' : '  ') + row.name.padEnd(9, ' ') +
      row.a.padEnd(10, ' ') + row.b;
    r.drawTextShadow((RENDER_W - r.textWidth(line, 2)) / 2, y, line, col, 2);
    y += 24;
  }
  if (!g.touchDevice) {
    const hint = 'HOLD TAB TO KEEP IT OPEN';
    r.drawTextShadow((RENDER_W - r.textWidth(hint, 2)) / 2, RENDER_H - 56, hint,
      0xff909090, 2);
  }
}

// "Ask": turns a typed request into filters and a ranking, using fixed word lists. No AI and no network.
// c supplies the library and its lookups: tracks, bpm, est, genre, country, songC, key, fits, fam, hot, maybe, plays, note, owned, sounds, hasS, inSet, ref.
window.makeAsk = c => {
  const flat = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’.]/g, '');
  const words = s => flat(s).replace(/[^a-z0-9]+/g, ' ').trim();
  const GEN = [ // [words, test on the song's genre, name]
    ['cha ?cha ?chas?|cha ?cha|chachacha', /cha cha/, 'Cha cha chá'], ['boogaloo|bugalu', /boogaloo/, 'Boogaloo'], ['son montuno', /son montuno/, 'Son montuno'],
    ['salsa dura|dura|hard salsa', /salsa dura/, 'Salsa dura'], ['romantica|romantic|romantico|romanticas', /romantica/, 'Romántica'], ['salsa calena|calena', /salsa calena/, 'Salsa caleña'],
    ['modern salsa', /modern salsa/, 'Modern salsa'], ['timba|timbas', /timba/, 'Timba'], ['guaguancos?', /guaguanco/, 'Guaguancó'], ['mambos?', /mambo/, 'Mambo'], ['guarachas?', /guaracha/, 'Guaracha'],
    ['charangas?', /charanga/, 'Charanga'], ['pachangas?', /pachanga/, 'Pachanga'], ['descargas?', /descarga/, 'Descarga'], ['boleros?', /bolero/, 'Bolero'], ['latin jazz', /latin jazz/, 'Latin jazz'],
    ['tradicional|traditional', /tradicional/, 'Bachata tradicional'], ['moderna|modern|urbana|urban', /moderna|modern/, 'Modern'], ['sensual', /sensual/, 'Sensual'], ['cuban son|son cubano|(?<=[a-z] )son|^ son', /\bson\b/, 'Son']];
  const CTY = [['puerto rican?|puerto rico|boricuas?|pr', 'Puerto Rico'], ['dominicans?|dominican republic|dominicana|dr|rd', 'Dominican Republic'], ['cubans?|cuba|cubanos?|cubanas?', 'Cuba'], ['colombians?|colombia|colombianos?|colombianas?', 'Colombia'],
    ['venezuelans?|venezuela|venezolanos?|venezolanas?', 'Venezuela'], ['new york|ny|nyc|nuyorican|american|usa|united states', 'United States'], ['panamanian|panama', 'Panama'], ['peruvian|peru|peruanos?|peruanas?', 'Peru'], ['mexican|mexico', 'Mexico'], ['spain', 'Spain'], ['italian|italy', 'Italy'], ['nicaraguan?|nicaragua', 'Nicaragua'], ['japanese|japan', 'Japan']];
  const MOOD = [['smooth', 'chill', 'easy', 'soft', 'mellow', 'calm', 'relaxed', 'suave', 'gentle'], ['energetic', 'energy', 'hype', 'banger', 'explosive', 'intense', 'fire', 'powerful', 'peak']];
  const STOP = new Set(('a an the i me my mine you your we us it its is are be to of for in on at and or with some something somethin anything any song songs track tracks tune tunes music tema temas cancion canciones give show find play get want need would like please can could that thats this these those one ones good great nice best really very more most recommend recommendation suggest suggestion something what which whats should next after now then from by have has had do does dont not no but so just only also bpm bpms beats tempo speed key keys style genre type kind sort around about there here lets let looking look mix mixes match matches bring go goes going set list maybe who where when how many all every same feel feels feeling sounds sound sounding solo solos part parts heavy un una el la los las de del que con para y o por algo quiero dame busco mas muy como otro otra similar well known little bit lot lots').split(' '));
  const KEYN = { c: 'C', 'c#': 'Db', db: 'Db', d: 'D', 'd#': 'Eb', eb: 'Eb', e: 'E', f: 'F', 'f#': 'F#', gb: 'F#', g: 'G', 'g#': 'Ab', ab: 'Ab', a: 'A', 'a#': 'Bb', bb: 'Bb', b: 'B' };

  return text => {
    let s = ' ' + flat(text).replace(/[^a-z0-9#~-]+/g, ' ').replace(/ - /g, '-').trim() + ' ';
    const hard = [], say = [], un = []; let limit = 0, ref = null, near = null, order = '', surprise = false, moods = [], bpmT = null, wantsB = false, needRef = false, like = '';
    const NEG = '((?:no|not|without|except|minus|sin|nothing|never|non)(?: any| too| a)? )?';
    const eat = (re, f) => { const m = new RegExp('(?<= )(?:' + re + ')(?= )').exec(s); if (!m) return null; s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); s = s.replace(/ +/g, ' '); if (!s.startsWith(' ')) s = ' ' + s; if (f) f(m); return m };
    const add = (id, label, t, why, soft) => { hard.push({ id, label, t, why, soft }); say.push(label) };
    const L = c.tracks();
    // how many
    s = s.replace(/ (\d{1,2})(?= (?:[a-z]+ ){0,3}(?:songs?|tracks|tunes|temas|canciones|options|ideas) )/, (_, n) => { limit = +n; return '' }); if (!limit) eat('top (\\d{1,2})', m => limit = +m[1]);
    // names: an artist or a title already in the library, longest first
    const names = new Map(), titles = new Map(); L.forEach(t => { t.a.forEach(a => { const n = words(a.n); if (n.length > 2) names.set(n, a) }); const n = words(t.n); if (n.length > 3 && !titles.has(n)) titles.set(n, t) });
    const plain = () => ' ' + s.replace(/[^a-z0-9]+/g, ' ').trim() + ' ', longest = (map, ok) => { const p = plain(); let b = ''; for (const n of map.keys()) if (n.length > b.length && p.includes(' ' + n + ' ') && ok(n, p)) b = n; return b };
    const drop = n => { s = plain().replace(' ' + n + ' ', ' ') };
    const LIKE = /(?:like|after|similar to|goes with|mixes with|mix with|fits with|match|than|como|despues de|con) $/;
    { const tn = longest(titles, (n, p) => LIKE.test(p.slice(0, p.indexOf(' ' + n + ' ') + 1))); const an = longest(names, (n, p) => n.includes(' ') || /(?:by|de|artist|like|como|from) $/.test(p.slice(0, p.indexOf(' ' + n + ' ') + 1)));
      if (tn && tn.length >= an.length) { ref = titles.get(tn); drop(tn) }
      else if (an) { const p = plain(), lk = /(?:like|similar to|como) $/.test(p.slice(0, p.indexOf(' ' + an + ' ') + 1)), no = /(?:no|not|except|without) (?:by )?$/.test(p.slice(0, p.indexOf(' ' + an + ' ') + 1)); const A = names.get(an), is = t => t.a.some(a => words(a.n) === an); drop(an);
        if (no) add('artist', 'not ' + A.n, t => !is(t));
        else if (lk) { const mine = L.filter(is), g = {}; mine.forEach(t => { const x = c.genre(t).v; if (x) g[x] = (g[x] || 0) + 1 }); const top = Object.keys(g).sort((x, y) => g[y] - g[x])[0]; like = A.n; if (top) { add('genre', 'in the style of ' + A.n + ' (' + top + ')', t => !is(t) && c.genre(t).v === top, () => 'same style') } else add('artist', 'by ' + A.n, is) }
        else add('artist', 'by ' + A.n, is) } }
    // compared with another song
    const REFW = '(?: (?:than|as|from|to|after|with))?(?: (?:this|that|the|my))?(?: (?:one|song|last|last one|last song|current song|current|playing|now|it))*';
    const rel = (re, f) => eat(re + REFW, () => { needRef = true; f() }); let step = '';
    rel('(?:a (?:bit|little) |slightly |un poco )?(?:faster|quicker|speed (?:it )?up|mas rapid[oa]s?|pick (?:it|things) up)', () => step = 'faster') || rel('(?:a (?:bit|little) |slightly |un poco )?(?:slower|slow (?:it )?down|bring (?:it|things) down|cool (?:it )?down|calmer|mas lent[oa]s?)', () => step = 'slower');
    rel('same (?:style|genre|vibe)', () => like = like || '*');
    rel('(?:same (?:bpm|tempo|speed)|similar|like (?=this|that|it)|like (?:this|that|it)|goes with|fits(?: with)?|fits next|mix(?:es)? with|(?:to |what )?play(?:s)? (?:next|after)|what(?:s)? next|whats next|next song|after (?=this|that|it)|after (?:this|that|it)|parecid[oa]s?)', () => step = step || 'close');
    rel('(?:same key|matching keys?|keys? (?:that )?(?:fit|match)|in key|harmonic)', () => order = 'key');
    if (ref) needRef = true; if (needRef && !ref) ref = c.ref();
    if (needRef && !ref) return { need: 'song' };
    // popularity, owned, played
    eat('(?:not|un|less|isnt|arent|no) ?(?:too )?(?:popular|famous|well known|universal|hits?)|deep cuts?|rare|hidden gems?|lesser known|unknown|underrated', () => add('hot', 'not a big hit', t => !c.hot(t) && !c.maybe(t)));
    eat('popular|populares|universal|famous|well known|widely known|hits?|crowd pleasers?|classics?|clasic[oa]s?|safe|safe picks?|everyone knows|everybody knows|singable|sing ?along', () => add('hot', 'popular', t => c.hot(t) || c.maybe(t), t => c.hot(t) ? 'popular' : 'widely known'));
    eat('(?:i |that i )?(?:dont|do not|not) own(?:ed)?|(?:i |that i )?(?:need|have) to buy|not owned|missing files?', () => add('own', 'not marked as owned', t => !c.owned(t))) || eat('(?:that )?(?:i )?own(?:ed)?|offline|i have the file', () => add('own', 'owned', t => c.owned(t), () => 'owned'));
    eat('(?:that |which )?(?:i |ive |i have )?(?:havent|have not|never|not|didnt|did not|unplayed|no he)(?: (?:played|play|used|tocado))?(?: (?:yet|before|lately|recently|in a while))?(?<=played|play|used|unplayed|yet|lately|recently|tocado|while)|unplayed|fresh|new to me', () => add('plays', 'never played in Serato', t => !c.plays(t), () => 'not played yet')) || eat('(?:my )?(?:most played|favou?rites?|go ?to|staples|i play (?:a lot|most))', () => { add('plays', 'played in Serato', t => c.plays(t) > 0, t => c.plays(t) + (c.plays(t) === 1 ? ' play' : ' plays')); order = 'plays' });
    eat('not (?:already )?in (?:my |the )?set(?: list)?', () => add('set', 'not in your set', t => !c.inSet(t.id)));
    eat('surprise(?: me)?|random|sorprendeme|anything', () => { surprise = true });
    // sounds, from the "Salsa - ..." playlists and notes
    for (const p of c.sounds()) { const n = words(p.name), a = n.replace(/s$/, ''); const m = eat(NEG + '(?:' + a + 's?)(?: (?:solos?|heavy|driven|feature[sd]?|part))?'); if (!m) continue; const has = t => c.hasS(t, p.uri) || (' ' + words(c.note(t))).includes(' ' + a); if (m[1]) add('sound', 'no ' + p.name.toLowerCase(), t => !has(t)); else add('sound', p.name.toLowerCase(), has, () => p.name.toLowerCase(), 1) }
    // genre, family, country, key
    { const inc = [], exc = []; for (const [w, re, name] of GEN) { const m = eat(NEG + '(?:' + w + ')'); if (m) (m[1] ? exc : inc).push([re, name]) }
      const G = t => words(c.genre(t).v); if (inc.length) add('genre', inc.map(x => x[1]).join(' or '), t => inc.some(x => x[0].test(G(t)))); exc.forEach(x => add('genre', 'not ' + x[1], t => !x[0].test(G(t)))) }
    for (const f of ['bachata', 'salsa']) { const m = eat(NEG + f + 's?'); if (m && !hard.some(h => h.id === 'fam')) add('fam', (m[1] ? 'not ' : '') + f, t => (c.fam(t) === f) !== !!m[1]) }
    { const inc = []; for (const [w, name] of CTY) { const m = eat(NEG + '(?:from (?:the )?)?(?:the )?(?:' + w + ')'); if (!m) continue; if (m[1]) add('country', 'not from ' + name, t => c.country(t) !== name); else inc.push(name) } if (inc.length) add('country', 'from ' + inc.join(' or '), t => inc.includes(c.country(t)) || inc.includes(c.songC(t))) }
    { const kk = m => { let k = m; add('key', 'mixes with ' + k, t => c.key(t) && c.fits(k, c.key(t)), () => 'keys fit') }; eat('(?:in |key of |key )*(\\d{1,2})([ab])', m => { const k = Object.keys(c.CAM).find(k => c.CAM[k] === m[1] + m[2].toUpperCase()); if (k) kk(k) }) || eat('(?:in |key of |key )*([a-g][#b]?) ?(minor|major|min|maj|m)', m => { const k = KEYN[m[1]]; if (k) kk(k + (/^m(?!aj)/.test(m[2]) ? 'm' : '')) }) || eat('(?:in |key of |in the key of )([a-g][#b]?)', m => kk(KEYN[m[1]])) }
    // tempo
    const B = (lo, hi, label, mid) => { wantsB = true; near = mid || null; add('bpm', label, t => { const v = c.bpm(t); return v >= lo && v <= hi }); bpmT = [lo, hi] };
    const N = '(\\d{2,3})', U = '(?: ?bpms?)?';
    eat('(?:between |from |entre )?' + N + ' ?(?:-|to|and|a|y) ?' + N + U, m => { const a = Math.min(+m[1], +m[2]), b = Math.max(+m[1], +m[2]); if (a >= 50 && b <= 260) B(a, b, a + ' to ' + b + ' BPM') })
      || eat('(?:under|below|less than|slower than|up to|at most|max|menos de) ' + N + U, m => B(1, +m[1] - 1, 'under ' + m[1] + ' BPM'))
      || eat('(?:over|above|more than|faster than|at least|min|mas de) ' + N + U, m => B(+m[1], 400, m[1] + ' BPM and up'))
      || eat('(?:around |about |near |close to |roughly |like |at |~ ?|como |alrededor de )*' + N + U, m => { const v = +m[1]; if (v >= 50 && v <= 260) B(v - 5, v + 5, 'about ' + v + ' BPM', v) });
    if (ref) { const v = c.bpm(ref); if (!v && (step || !wantsB)) return { need: 'bpm', ref };
      if (step === 'faster') B(v + 2, v + 14, 'a little faster than ' + ref.n, v + 7); else if (step === 'slower') B(v - 14, v - 2, 'a little slower than ' + ref.n, v - 7); else if (!wantsB) B(v - 5, v + 5, 'close in tempo to ' + ref.n, v);
      if (!hard.some(h => h.id === 'fam' || h.id === 'genre')) hard.push({ id: 'fam', t: t => c.fam(t) === c.fam(ref) }); if (like === '*' && c.genre(ref).v) add('genre', 'same style', t => c.genre(t).v === c.genre(ref).v); hard.push({ id: 'self', t: t => t.id !== ref.id && !c.inSet(t.id) && t.a[0]?.id !== ref.a[0]?.id }) }
    else if (!wantsB) { const sp = /(?<= )(fast|upbeat|rapid[oa]s?|high energy|slow|lent[oa]s?|medium|mid ?tempo)(?= )/.exec(s); if (sp) { eat(sp[1]); const f = hard.filter(h => ['fam', 'genre'].includes(h.id)), v = L.filter(t => f.every(h => h.t(t))).map(c.bpm).filter(Boolean).sort((a, b) => a - b); if (v.length > 8) { const q = x => v[Math.floor(v.length * x)]; if (/^(slow|lent)/.test(sp[1])) B(1, q(.3), 'on the slower side (up to ' + q(.3) + ')'); else if (/^(med|mid)/.test(sp[1])) B(q(.35), q(.65), 'medium tempo (' + q(.35) + ' to ' + q(.65) + ')'); else B(q(.7), 400, 'on the faster side (' + q(.7) + ' and up)') } } }
    // anything left is looked for in notes and titles
    const rest = words(s).split(' ').filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)); const txt = t => ' ' + words(c.note(t)) + ' ';
    for (const w of [...new Set(rest)]) { const g = MOOD.find(m => m.includes(w)), ws = g || [w]; const f = t => { const x = txt(t); return ws.find(z => x.includes(' ' + z)) }; if (L.some(f)) moods.push([w, f]); else if (L.some(t => words(t.n).includes(w))) moods.push([w, t => words(t.n).includes(w) && w, 1]); else un.push(w) }
    if (!hard.length && !surprise && !moods.some(m => !m[2])) return { plain: true };

    if (!hard.length && !surprise) { const only = moods.filter(m => !m[2]); add('mood', only.map(m => '“' + m[0] + '” in your notes').join(' or '), t => only.some(m => m[1](t))) }
    // search, and loosen one thing at a time if nothing fits
    const base = L.filter(t => !c.hidden(t)); let use = hard.slice(), out = [], left = []; const run = h => base.filter(t => h.every(x => x.t(t))); out = run(use); const order2 = ['key', 'sound', 'plays', 'own', 'hot', 'country', 'genre', 'bpm'];
    if (!out.length) for (const id of order2) { const g = use.filter(h => h.id === id), nu = use.filter(h => h.id !== id); if (!g.length || !nu.some(h => h.label)) continue; const o = run(nu); if (o.length) { out = o; use = nu; left = g.map(h => h.label); break } }
    for (const id of order2) { if (out.length) break; const g = use.filter(h => h.id === id); if (!g.length) continue; const nu = use.filter(h => h.id !== id); if (!nu.some(h => h.label)) break; left.push(...g.map(h => h.label)); use = nu; out = run(use) }
    const noB = wantsB && use.some(h => h.id === 'bpm') ? base.filter(t => !c.bpm(t) && use.every(h => h.id === 'bpm' || h.t(t))).length : 0;
    const rk = ref && c.key(ref), rv = ref && c.bpm(ref), seen = {}; let sc = out.map(t => { const why = []; let p = 0; const v = c.bpm(t);
      if (rv && v) { const d = v - rv; why.push(d ? Math.abs(d) + ' BPM ' + (d > 0 ? 'faster' : 'slower') : 'same BPM') } if (near && v) p += 2 - Math.min(2, Math.abs(v - near) / 5);
      if (rk && c.key(t) && c.fits(rk, c.key(t))) { p += 1.5 + (order === 'key' ? 4 : 0); why.push('keys fit') }
      if (ref && c.genre(ref).v && c.genre(ref).v === c.genre(t).v) { p += 1.5; if (like !== '*') why.push('same style') }
      moods.forEach(([w, f, title]) => { const z = f(t); if (z) { p += 4; why.push(title ? 'title has “' + w + '”' : 'your note says ' + z) } });
      use.forEach(h => { const x = h.why && h.why(t); if (x && !why.includes(x)) why.push(x) });
      if (c.hot(t)) { p += 2; if (!why.includes('popular')) why.push('popular') } else if (c.maybe(t)) p += 1; const n = c.plays(t); p += Math.min(1.2, n / 4) + (order === 'plays' ? n * 3 : 0); if (c.genre(t).ok) p += .7; if (c.est(t)) p -= .5; if (surprise) p += Math.random() * 6;
      return { t, p, why } }).sort((x, y) => y.p - x.p || x.t.n.localeCompare(y.t.n));
    if (!hard.some(h => h.id === 'artist')) { sc.forEach(x => { const a = x.t.a[0]?.id; seen[a] = (seen[a] || 0) + 1; x.p -= (seen[a] - 1) * .9 }); sc.sort((x, y) => y.p - x.p) } // spread the artists out
    const m = new Map(); sc.slice(0, limit || 1e9).forEach((x, i) => m.set(x.t.id, { i, why: x.why.slice(0, 3).join(', ') }));
    return { text, m, say: say.filter(x => !left.includes(x)), left, un, noB, moods: moods.map(x => [x[0], sc.filter(y => x[1](y.t)).length]), ref, surprise };
  };
};

import { storyOpener } from '../game/batch3'
import { reasonOf } from '../game/more'
import type { History as HistoryData, Player, ReasonCount, StoryRecord } from '../game/rules'
import { weekLabel } from '../lib/format'

/** Each of your top 3 reasons, all time. */
function WhyBoard({ reasons, me }: { reasons: ReasonCount[]; me: Player }) {
  if (reasons.length === 0) return null
  return (
    <div className="card why-board" data-testid="why-board">
      <h3>Why you miss each other</h3>
      <div className="trophy-row">
        {(['Aleem', 'Nurul'] as const).map((p) => {
          const top = reasons.filter((r) => r.player === p).slice(0, 3)
          return (
            <div key={p} className="why-col">
              <b>{p}{p === me && ' (you)'}</b>
              {top.length === 0 ? <small className="muted">no reasons yet</small> : (
                <ol>
                  {top.map((r) => <li key={r.reason}>{reasonOf(r.reason)?.icon} {reasonOf(r.reason)?.label} <small>×{r.n}</small></li>)}
                </ol>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function verdict(r: HistoryData['rows'][number], me: Player) {
  const who = (p: Player) => (p === me ? 'You' : p)
  if (r.current) {
    if (r.aleem + r.nurul === 0) return 'Just started'
    return r.winner === 'tie' ? 'Neck and neck so far' : `${who(r.winner)} leading so far`
  }
  if (r.winner === 'tie') return 'A tie. Same brain.'
  return `🏆 ${who(r.winner)} missed more`
}

/** Our Story: every story you've written together, newest first. */
function Stories({ stories }: { stories: StoryRecord[] }) {
  if (stories.length === 0) return null
  return (
    <div className="card stories" data-testid="stories">
      <h3>📖 Our stories</h3>
      {stories.map((s) => (
        <article key={s.id} className="story-kept">
          <time>{weekLabel(s.day)}</time>
          <p>
            <span className="opener">{storyOpener(s.seed)}</span>{' '}
            {s.lines.filter((l) => l.line).map((l) => <span key={l.n} className={l.player === 'Aleem' ? 'a' : 'n'}>{l.line} </span>)}
          </p>
        </article>
      ))}
    </div>
  )
}

export function History({ data, me, reasons = [], stories = [], onBack }: {
  data: HistoryData
  me: Player
  reasons?: ReasonCount[]
  stories?: StoryRecord[]
  onBack(): void
}) {
  const { rows, trophies, allTime, streak } = data
  const finished = rows.filter((r) => !r.current).length
  return (
    <section className="history" aria-labelledby="history-title">
      <div className="history-top">
        <button className="link back" onClick={onBack}>← back to the rope</button>
        <h2 id="history-title">History</h2>
      </div>

      <div className="card history-summary">
        <div className="trophy-row">
          {(['Aleem', 'Nurul'] as const).map((p) => (
            <div key={p} className={`trophy trophy-${p.toLowerCase()}`}>
              <span className="trophy-count" data-testid={`trophies-${p}`}>🏆 {trophies[p]}</span>
              <span className="trophy-name">{p}{p === me && ' (you)'}</span>
              <small>{allTime[p]} pts all time</small>
            </div>
          ))}
        </div>
        <p className="history-line">
          {finished === 0
            ? 'The first season ends Sunday at midnight.'
            : streak && streak.weeks > 1
              ? `${streak.player === me ? 'You have' : `${streak.player} has`} won ${streak.weeks} weeks in a row`
              : `${finished} season${finished > 1 ? 's' : ''} played`}
        </p>
      </div>

      <WhyBoard reasons={reasons} me={me} />
      <Stories stories={stories} />

      {rows.length === 0 ? (
        <p className="muted center-text">No seasons yet. Go miss someone.</p>
      ) : (
        <ol className="weeks">
          {rows.map((r) => {
            const total = r.aleem + r.nurul
            const aleemShare = total === 0 ? 50 : (r.aleem / total) * 100
            return (
              <li key={r.week_start} className={`card week${r.current ? ' current' : ''} won-${r.winner.toLowerCase()}`} data-testid="week">
                <div className="week-head">
                  <span>Week of {weekLabel(r.week_start)}</span>
                  {r.current && <span className="live-tag">this week</span>}
                </div>
                <p className="week-verdict">{verdict(r, me)}</p>
                <div className="week-score">
                  <b className="a">{r.aleem}</b>
                  <div className="tug-bar" role="img" aria-label={`Aleem ${r.aleem}, Nurul ${r.nurul}`}>
                    <span style={{ width: `${aleemShare}%` }} />
                  </div>
                  <b className="n">{r.nurul}</b>
                </div>
                <ul className="week-stats">
                  <li>♥ {r.aleem_misses} vs {r.nurul_misses} misses</li>
                  {r.same_brains > 0 && <li>🧠 {r.same_brains} Same Brain{r.same_brains > 1 ? 's' : ''}</li>}
                  {r.longest_rally > 1 && <li>🏓 rally of {r.longest_rally}</li>}
                  {r.aleem_proven + r.nurul_proven > 0 && <li>🔍 {r.aleem_proven} vs {r.nurul_proven} proven</li>}
                  {r.aleem_bluffs + r.nurul_bluffs > 0 && <li>🤥 bluffs {r.aleem_bluffs}–{r.nurul_bluffs}</li>}
                  {r.aleem_duels + r.nurul_duels > 0 && <li>⚔️ versus {r.aleem_duels}–{r.nurul_duels}</li>}
                  {r.hands > 0 && <li>🤝 held hands +{r.hands}</li>}
                  {r.tot > 0 && <li>🤔 This or That +{r.tot}</li>}
                  {r.best_chapteh > 0 && <li>🪶 chapteh rally of {r.best_chapteh}</li>}
                  {r.hth > 0 && <li>💬 Heart to Heart +{r.hth}</li>}
                  {r.agak > 0 && <li>🎯 Agak Agak +{r.agak}</li>}
                  {r.cannot > 0 && <li>🙊 Cannot Say! +{r.cannot}</li>}
                  {r.doodle > 0 && <li>✏️ Doodle Day +{r.doodle}</li>}
                  {r.draw > 0 && <li>🎨 Draw &amp; Guess +{r.draw}</li>}
                  {r.sync > 0 && <li>🥁 In Sync +{r.sync}</li>}
                  {r.best_golf > 0 && <li>⛳ best round {r.best_golf} strokes</li>}
                  {r.ttl > 0 && <li>🤥 Two Truths &amp; a Lie +{r.ttl}</li>}
                  {r.story > 0 && <li>📖 Our Story +{r.story}</li>}
                  {r.best_tower > 0 && <li>🍞 toast tower {r.best_tower} high</li>}
                  {r.aleem_solo + r.nurul_solo > 0 && <li>🕹️ solo {r.aleem_solo}–{r.nurul_solo}</li>}
                  {r.aleem_comeback + r.nurul_comeback > 0 && <li>🔥 comebacks +{r.aleem_comeback} vs +{r.nurul_comeback}</li>}
                </ul>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

'use strict';

// The standalone runtime may also receive a profile from an older host.
function applicableGuidance(guidance, state, actions) {
  const scope = guidance?.policy?.scope;
  if (!scope || scope === 'all') return guidance;
  function classify(s) {
    if (/\b(?:play_cards?|end_turn|attack|combat|battle|discard_cards?)\b|战斗|本回合|斩杀|出牌/i.test(s)) return 'combat';
    if (/\b(?:shop|buy(?:_\w+)?|sell(?:_\w+)?|reroll(?:_\w+)?|purchase(?:_\w+)?)\b|商店|购买|重掷/i.test(s)) return 'shop';
    if (/\b(?:reward\w*|card_reward|select_card|choose_card|skip_reward|take_card)\b|选牌|选奖励|战利品|抓牌奖励|卡牌奖励/i.test(s)) return 'reward';
  }
  const live = classify(actions.map(a => a.name).join(' '));
  const scene = live === 'combat' || live === 'shop' ? live : classify(state) || live;
  return scene === scope ? guidance : null;
}

/**
 * 一致性 Token 估算器（同一分词规则用于对比“全历史重发”与“压缩摘要”）。
 */
function estimateTokens(text) {
  if (!text) return 0;
  const str = typeof text === 'string' ? text : JSON.stringify(text);
  let tokens = 0;
  const cjk = str.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g);
  if (cjk) tokens += Math.ceil(cjk.length * 1.2);
  const rest = str.replace(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g, ' ');
  const words = rest.match(/[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g);
  if (words) tokens += Math.ceil(words.length * 0.75);
  return Math.max(1, tokens);
}

function clampText(text, maxChars) {
  const str = String(text || '').trim();
  if (!maxChars || maxChars <= 0) return '';
  if (str.length <= maxChars) return str;
  if (maxChars <= 1) return str.slice(0, maxChars);
  return str.slice(0, maxChars - 1) + '…';
}

class ContextCompressor {
  constructor({
    maxHistoryEntries = 3,
    maxNotes = 6,
    maxSummaryChars = 360,
    maxPlaybookChars = 1200,
    maxWeightChars = 520,
    maxAuxiliaryChars = 1900,
    playbookEntries = [],
    weightGuidance = null,
  } = {}) {
    this.maxHistoryEntries = maxHistoryEntries;
    this.maxNotes = maxNotes;
    this.maxSummaryChars = maxSummaryChars;
    this.maxPlaybookChars = maxPlaybookChars;
    this.maxWeightChars = maxWeightChars;
    this.maxAuxiliaryChars = maxAuxiliaryChars;
    this.playbookEntries = Array.isArray(playbookEntries) ? playbookEntries.slice(0, 12) : [];
    this.weightGuidance = weightGuidance || null;
    this.rollingSummary = '';
    this.strategyNotes = [];
    this.rawHistory = [];
    this.recentEvents = [];
    this.stats = {
      turns: 0,
      compressedInputTokens: 0,
      baselineFullHistoryTokens: 0,
      retryTokens: 0,
    };
  }

  setPlaybookEntries(entries) {
    this.playbookEntries = Array.isArray(entries) ? entries.slice(0, 12) : [];
  }

  setWeightGuidance(guidance) {
    this.weightGuidance = guidance || null;
  }

  reset() {
    this.rollingSummary = '';
    this.strategyNotes = [];
    this.rawHistory = [];
    this.recentEvents = [];
    this.stats = {
      turns: 0,
      compressedInputTokens: 0,
      baselineFullHistoryTokens: 0,
      retryTokens: 0,
    };
  }

  recordEvent(text, { ephemeral = false } = {}) {
    const clean = String(text || '').trim();
    if (!clean) return;
    if (ephemeral) return;
    if (this.rawHistory.at(-1) === clean) return;
    this.rawHistory.push(clean);
    if (this.rawHistory.length > 256) this.rawHistory.shift();

    this.recentEvents.push(clean);
    if (this.recentEvents.length > this.maxHistoryEntries) {
      const evicted = this.recentEvents.shift();
      this._foldIntoSummary(evicted);
    }
  }

  addStrategyNote(note) {
    const clean = String(note || '').trim().slice(0, 100);
    if (!clean) return;
    if (this.strategyNotes.includes(clean)) return;
    this.strategyNotes.push(clean);
    if (this.strategyNotes.length > this.maxNotes) {
      this.strategyNotes.shift();
    }
  }

  _foldIntoSummary(entry) {
    const compact = entry.replace(/\s+/g, ' ').slice(0, 80);
    const joined = this.rollingSummary ? `${this.rollingSummary} | ${compact}` : compact;
    if (joined.length <= this.maxSummaryChars) {
      this.rollingSummary = joined;
    } else {
      this.rollingSummary = joined.slice(joined.length - this.maxSummaryChars);
    }
  }

  /**
   * 对拼装后的辅助上下文（攻略含标签、权重摘要、手记、近期事件、滚动摘要）施加最终总预算，
   * 绝不裁剪当前局面 latestState、query 或合法动作 legalActions。
   */
  _assembleAuxiliary({ playbookNotes, weightSummary, rollingSummary, strategyNotes, recentEvents }) {
    let pb = [];
    let pbChars = 0;
    for (const rawLine of playbookNotes) {
      const line = clampText(rawLine, 220);
      if (!line) continue;
      if (pb.length > 0 && pbChars + line.length > this.maxPlaybookChars) break;
      const fitted = pb.length === 0 ? clampText(line, this.maxPlaybookChars) : line;
      pb.push(fitted);
      pbChars += fitted.length;
    }

    let wg = weightSummary ? clampText(weightSummary, this.maxWeightChars) : '';
    let summary = clampText(rollingSummary || '(开局)', this.maxSummaryChars);
    let notes = strategyNotes.map((n) => clampText(n, 100)).filter(Boolean);
    let events = recentEvents.map((ev) => clampText(ev, 240)).filter(Boolean);

    const totalLen = () =>
      pb.reduce((s, x) => s + x.length, 0) +
      wg.length +
      summary.length +
      notes.reduce((s, x) => s + x.length, 0) +
      events.reduce((s, x) => s + x.length, 0);

    const limit = this.maxAuxiliaryChars;
    if (limit > 0 && totalLen() > limit) {
      // 1. Drop oldest recentEvents first
      while (events.length > 0 && totalLen() > limit) {
        events.shift();
      }
      // 2. Drop oldest strategyNotes
      while (notes.length > 0 && totalLen() > limit) {
        notes.shift();
      }
      // 3. Trim rollingSummary (can shrink down to 0 if budget is very small)
      if (totalLen() > limit && summary.length > 0) {
        const excess = totalLen() - limit;
        const target = Math.max(0, summary.length - excess);
        summary = target >= 8 ? clampText(summary, target) : '';
      }
      // 4. Trim lower-priority tail of playbook entries (keep #1 top-weighted entry as long as possible)
      while (pb.length > 1 && totalLen() > limit) {
        pb.pop();
      }
      // 5. Trim or drop weightGuidance summary if still over budget
      if (totalLen() > limit && wg.length > 0) {
        const excess = totalLen() - limit;
        const target = Math.max(0, wg.length - excess);
        wg = target >= 8 ? clampText(wg, target) : '';
      }
      // 6. Final strict clamp on remaining playbook entry so totalLen() is guaranteed <= limit
      if (totalLen() > limit && pb.length === 1) {
        const excess = totalLen() - limit;
        const target = Math.max(0, pb[0].length - excess);
        if (target >= 4) pb[0] = clampText(pb[0], target);
        else pb = [];
      }
    }

    return {
      playbookNotes: pb,
      weightSummary: wg,
      rollingSummary: summary,
      strategyNotes: notes,
      recentEvents: events,
    };
  }

  buildPayload(snapshot) {
    const legalActions = this.selectLegalActions(snapshot);
    const latestContext = snapshot.context.length
      ? snapshot.context[snapshot.context.length - 1]
      : '';
    const forceState = snapshot.force?.state || '';
    const forceQuery = snapshot.force?.query || '';
    const primaryState = forceState || latestContext;

    const rawPlaybookNotes = this.playbookEntries.slice(0, 12).map((e) => {
      const outcomeTag =
        e.outcome === 'loss'
          ? `败局避坑|权重${Number(e.weight || 2).toFixed(1)}`
          : e.outcome === 'abandoned'
            ? `中途结束|权重${Number(e.weight || 1.8).toFixed(1)}`
            : e.outcome === 'win'
              ? `胜局经验|权重${Number(e.weight || 1).toFixed(1)}`
              : `手记|权重${Number(e.weight || 1.5).toFixed(1)}`;
      const tag = `${e.pinned ? '置顶|' : ''}${outcomeTag}|${e.situation || '攻略'}`;
      return `[${tag}] ${e.title ? e.title + '：' : ''}${e.lesson}`;
    });

    const aux = this._assembleAuxiliary({
      playbookNotes: rawPlaybookNotes,
      weightSummary: applicableGuidance(this.weightGuidance,primaryState,legalActions)?.summaryText || '',
      rollingSummary: this.rollingSummary || '(开局)',
      strategyNotes: this.strategyNotes,
      recentEvents: this.recentEvents.slice(-this.maxHistoryEntries),
    });

    const compressedPayload = {
      game: snapshot.game,
      stateVersion: snapshot.stateVersion,
      rollingSummary: aux.rollingSummary,
      strategyNotes: aux.strategyNotes,
      gamePlaybook: aux.playbookNotes,
      ...(aux.weightSummary ? { weightGuidance: aux.weightSummary } : {}),
      recentEvents: aux.recentEvents,
      latestState: primaryState,
      query: forceQuery || '请根据当前局面选择最合理的合法动作。',
      legalActions: legalActions.map((a) => ({
        name: a.name,
        description: a.description,
        schema: a.schema || null,
      })),
    };

    const baselinePayload = {
      game: snapshot.game,
      stateVersion: snapshot.stateVersion,
      fullHistory: this.rawHistory.length ? this.rawHistory : snapshot.context,
      latestState: primaryState,
      query: forceQuery || '请根据当前局面选择最合理的合法动作。',
      legalActions: compressedPayload.legalActions,
    };

    const compressedTokens = estimateTokens(compressedPayload);
    const baselineTokens = estimateTokens(baselinePayload);
    this.stats.turns += 1;
    this.stats.compressedInputTokens += compressedTokens;
    this.stats.baselineFullHistoryTokens += baselineTokens;

    return {
      payload: compressedPayload,
      legalActions,
      turnTokens: {
        compressed: compressedTokens,
        baseline: baselineTokens,
        savedPercent:
          baselineTokens > 0
            ? Number((((baselineTokens - compressedTokens) / baselineTokens) * 100).toFixed(1))
            : 0,
      },
    };
  }

  addRetryTokens(text) {
    const t = estimateTokens(text);
    this.stats.retryTokens += t;
    this.stats.compressedInputTokens += t;
  }

  getSavingsReport() {
    const base = this.stats.baselineFullHistoryTokens;
    const comp = this.stats.compressedInputTokens;
    const savedRatio = base > 0 ? (base - comp) / base : 0;
    return {
      turns: this.stats.turns,
      baselineFullHistoryTokens: base,
      compressedInputTokens: comp,
      retryTokens: this.stats.retryTokens,
      savedPercent: Number((savedRatio * 100).toFixed(1)),
    };
  }

  selectLegalActions(snapshot) {
    const registered = Array.isArray(snapshot.actions) ? snapshot.actions : [];
    const allowed = snapshot.force?.action_names;
    if (Array.isArray(allowed) && allowed.length > 0) {
      const set = new Set(allowed);
      return registered.filter((a) => set.has(a.name));
    }
    return registered;
  }
}

module.exports = { estimateTokens, ContextCompressor, clampText, applicableGuidance };

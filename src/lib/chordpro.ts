import { ChordAnchor, Footnote, LyricLine, Pass, Section, Song } from '@/types/chordsketch';
import { parseChordInput } from './music';

function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
}

export function seedSongFromPlainLyrics(params: {
  title: string;
  subtitle?: string;
  key: string;
  timeSignature: string;
  rawText: string;
}): Song {
  const { title, subtitle, key, timeSignature, rawText } = params;
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');

  const passes: Pass[] = [];
  let currentPass: Pass = {
    id: makeId('pass'),
    label: `PASS 1 (${key.toUpperCase()})`,
    sections: [],
  };
  passes.push(currentPass);

  let currentSection: Section | null = null;
  let lineCounter = 1;
  let verseCounter = 1;

  const ensureSection = (defaultLabel?: string): Section => {
    if (!currentSection) {
      currentSection = {
        id: makeId('sec'),
        label: defaultLabel || `SECTION ${verseCounter++}`,
        lines: [],
      };
      currentPass.sections.push(currentSection);
    }
    return currentSection;
  };

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (currentSection && currentSection.lines.length > 0) {
        currentSection = null;
      }
      continue;
    }

    const passHeaderMatch = trimmed.match(/^(?:\[|=+\s*)?(pass\s*\d+[^\]=]*)(?:\]|\s*=+)?$/i);
    if (passHeaderMatch && trimmed.length < 48) {
      if (currentPass.sections.length > 0) {
        currentPass = {
          id: makeId('pass'),
          label: passHeaderMatch[1].trim(),
          sections: [],
        };
        passes.push(currentPass);
        currentSection = null;
        lineCounter = 1;
      } else {
        currentPass.label = passHeaderMatch[1].trim();
      }
      continue;
    }

    const bracketSec = trimmed.match(/^\[([^\]]+)\]$/);
    const namedSec = trimmed.match(
      /^(verse(?:\s*\d+)?|refrain|chorus|bridge|intro|outro|tag|coda|interlude|turnaround|variation(?:\s*\d+)?|var(?:\s*\d+)?)\s*:?$/i
    );
    if (
      (bracketSec && !trimmed.includes(' ')) ||
      (bracketSec && trimmed.length < 36 && !raw.slice(trimmed.length)) ||
      namedSec
    ) {
      const labelText = (bracketSec ? bracketSec[1] : namedSec![1]).trim().toUpperCase();
      const looksLikeSingleChord = /^[A-G][#b]?(?:m|maj|min|dim|aug|sus|add|\d|\/|$)/i.test(
        bracketSec ? bracketSec[1].trim() : ''
      );
      if (!looksLikeSingleChord) {
        currentSection = {
          id: makeId('sec'),
          label: labelText,
          lines: [],
        };
        currentPass.sections.push(currentSection);
        continue;
      }
    }

    const sec = ensureSection(verseCounter === 1 ? 'VERSE' : `SECTION ${verseCounter}`);
    sec.lines.push({
      id: makeId('line'),
      lineNumber: `Line ${lineCounter++}`,
      lyrics: raw.replace(/\t/g, '  '),
      chords: [],
    });
  }

  if (currentPass.sections.length === 0) {
    currentPass.sections.push({
      id: makeId('sec'),
      label: 'VERSE',
      lines: [
        {
          id: makeId('line'),
          lineNumber: 'Line 1',
          lyrics: '',
          chords: [],
        },
      ],
    });
  }

  return {
    id: makeId('song'),
    title: title.trim() || 'Untitled Sketch',
    subtitle: subtitle?.trim() || undefined,
    key: key.trim() || 'C Major',
    timeSignature: timeSignature.trim() || '4/4',
    bpm: 76,
    updatedAt: new Date().toISOString(),
    passes,
    footnotes: [],
  };
}

export function parseChordProLine(input: string): { lyrics: string; chords: ChordAnchor[] } {
  let lyrics = '';
  const chords: ChordAnchor[] = [];
  let i = 0;

  while (i < input.length) {
    if (input[i] === '[') {
      const closeIdx = input.indexOf(']', i + 1);
      if (closeIdx !== -1) {
        const rawToken = input.slice(i + 1, closeIdx).trim();
        if (rawToken) {
          let tokenBody = rawToken;
          let footnoteRef: string | undefined;
          const fnCaret = tokenBody.match(/^(.*?)\^\{([^}]+)\}$/);
          const fnStars = tokenBody.match(/^(.*?)(\*{1,3}|†|‡)$/);
          if (fnCaret) {
            tokenBody = fnCaret[1].trim();
            footnoteRef = fnCaret[2].trim();
          } else if (fnStars && fnStars[1].trim().length > 0) {
            tokenBody = fnStars[1].trim();
            footnoteRef = fnStars[2];
          }

          // Check optional stacked sub syntax `[Main|Alt]` (Option 2)
          let mainBody = tokenBody;
          let altSymbol: string | undefined;
          const pipeIdx = tokenBody.indexOf('|');
          if (pipeIdx !== -1) {
            mainBody = tokenBody.slice(0, pipeIdx).trim();
            const parsedAlt = parseChordInput(tokenBody.slice(pipeIdx + 1).trim());
            if (parsedAlt.symbol) {
              altSymbol = parsedAlt.symbol;
            }
          }

          const parsed = parseChordInput(mainBody);
          if (parsed.symbol) {
            let anchorIdx = lyrics.length;
            if (chords.length > 0) {
              const prev = chords[chords.length - 1];
              if (
                anchorIdx <= prev.charIndex &&
                i >= input.replace(/(\s*\[[^\]]+\])+\s*$/, '').length
              ) {
                anchorIdx = Math.max(
                  lyrics.length + 1,
                  prev.charIndex + Math.max(3, prev.symbol.length + 2)
                );
              }
            }
            chords.push({
              id: makeId('ch'),
              symbol: parsed.symbol,
              ...(altSymbol ? { altSymbol } : {}),
              charIndex: anchorIdx,
              ...(parsed.isPassing ? { isPassing: true } : {}),
              ...(parsed.isHold ? { isHold: true } : {}),
              ...(footnoteRef ? { footnoteRef } : {}),
            });
          }
        }
        i = closeIdx + 1;
        continue;
      }
    }
    lyrics += input[i];
    i++;
  }

  const trimmedRightLyrics = lyrics.replace(/\s+$/, '');
  return { lyrics: trimmedRightLyrics, chords };
}

export function importFromChordPro(rawChordPro: string): Song {
  const lines = rawChordPro.replace(/\r\n/g, '\n').split('\n');
  let title = 'Imported Lead Sheet';
  let subtitle: string | undefined;
  let key = 'C Major';
  let timeSignature = '4/4';
  const footnotes: Footnote[] = [];

  const passes: Pass[] = [];
  let currentPass: Pass | null = null;
  let currentSection: Section | null = null;
  let lineNum = 1;

  const ensurePass = (label?: string): Pass => {
    if (!currentPass) {
      currentPass = {
        id: makeId('pass'),
        label: label || `PASS 1 (${key.toUpperCase()})`,
        sections: [],
      };
      passes.push(currentPass);
    }
    return currentPass;
  };

  const ensureSection = (label?: string): Section => {
    const p = ensurePass();
    if (!currentSection) {
      currentSection = {
        id: makeId('sec'),
        label: label || 'VERSE',
        lines: [],
      };
      p.sections.push(currentSection);
    }
    return currentSection;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (currentSection && currentSection.lines.length > 0) {
        currentSection = null;
      }
      continue;
    }

    const dirMatch = trimmed.match(/^\{([a-zA-Z_]+)(?:\s*:\s*(.*))?\}$/);
    if (dirMatch) {
      const dir = dirMatch[1].toLowerCase();
      const val = (dirMatch[2] ?? '').trim();

      if (dir === 'title' || dir === 't') {
        title = val || title;
      } else if (dir === 'subtitle' || dir === 'st') {
        subtitle = val || undefined;
      } else if (dir === 'key') {
        key = val || key;
      } else if (dir === 'time') {
        timeSignature = val || timeSignature;
      } else if (dir === 'comment' || dir === 'c') {
        const fnMatch = val.match(/^(?:footnote\s+)?(\*{1,3}|†|‡|#?\d+)\s*[:=]\s*(.+)$/i);
        if (fnMatch) {
          footnotes.push({ marker: fnMatch[1], text: fnMatch[2].trim() });
        } else if (/^pass\b/i.test(val) || /^var(?:iation)?\b/i.test(val)) {
          currentPass = {
            id: makeId('pass'),
            label: val,
            sections: [],
          };
          passes.push(currentPass);
          currentSection = null;
          lineNum = 1;
        } else if (val) {
          currentSection = {
            id: makeId('sec'),
            label: val,
            lines: [],
          };
          ensurePass().sections.push(currentSection);
        }
      } else if (dir === 'alt_line') {
        // Attach Option 1 stacked alt chord lane to the most recently parsed LyricLine
        if (currentSection && currentSection.lines.length > 0 && val) {
          const prevLine = currentSection.lines[currentSection.lines.length - 1];
          let altLabel = 'Alt';
          let chordProStr = val;
          const lblMatch = val.match(/^\[([^\]]+)\]\s*::\s*(.*)$/);
          if (lblMatch) {
            altLabel = lblMatch[1].trim() || 'Alt';
            chordProStr = lblMatch[2];
          }
          const parsedAltLine = parseChordProLine(chordProStr);
          prevLine.hasAltLane = true;
          prevLine.altLabel = altLabel;
          prevLine.altChords = parsedAltLine.chords;
        }
      } else if (dir.startsWith('start_of_') || dir === 'sov' || dir === 'soc' || dir === 'sob') {
        const defaultName =
          dir === 'soc' || dir === 'start_of_chorus'
            ? 'REFRAIN'
            : dir === 'sob' || dir === 'start_of_bridge'
              ? 'BRIDGE'
              : 'VERSE';
        currentSection = {
          id: makeId('sec'),
          label: val || defaultName,
          lines: [],
        };
        ensurePass().sections.push(currentSection);
      } else if (dir.startsWith('end_of_') || dir === 'eov' || dir === 'eoc' || dir === 'eob') {
        currentSection = null;
      }
      continue;
    }

    const secBracket = trimmed.match(/^\[([^\]]+)\]$/);
    if (secBracket) {
      const inner = secBracket[1].trim();
      const isSectionWord = /^(verse|refrain|chorus|bridge|intro|outro|coda|tag|pass|section)\b/i.test(
        inner
      );
      if (isSectionWord) {
        if (/^pass\b/i.test(inner)) {
          currentPass = { id: makeId('pass'), label: inner.toUpperCase(), sections: [] };
          passes.push(currentPass);
          currentSection = null;
          lineNum = 1;
        } else {
          currentSection = { id: makeId('sec'), label: inner.toUpperCase(), lines: [] };
          ensurePass().sections.push(currentSection);
        }
        continue;
      }
    }

    const parsedLine = parseChordProLine(rawLine);
    const sec = ensureSection();
    const newLine: LyricLine = {
      id: makeId('line'),
      lineNumber: `Line ${lineNum++}`,
      lyrics: parsedLine.lyrics,
      chords: parsedLine.chords,
    };
    sec.lines.push(newLine);
  }

  if (passes.length === 0) {
    passes.push({
      id: makeId('pass'),
      label: `PASS 1 (${key.toUpperCase()})`,
      sections: [{ id: makeId('sec'), label: 'VERSE', lines: [] }],
    });
  }

  return {
    id: makeId('song'),
    title,
    subtitle,
    key,
    timeSignature,
    bpm: 76,
    updatedAt: new Date().toISOString(),
    passes,
    footnotes,
  };
}

export function formatChordProToken(ch: ChordAnchor): string {
  const flags: string[] = [];
  if (ch.isPassing) flags.push('(passing)');
  if (ch.isHold) flags.push('(hold)');
  const flagText = flags.length ? flags.join('') : '';
  const altText = ch.altSymbol ? `|${ch.altSymbol}` : '';
  const fnText = ch.footnoteRef
    ? /^(\*{1,3}|†|‡)$/.test(ch.footnoteRef)
      ? ch.footnoteRef
      : `^{${ch.footnoteRef}}`
    : '';
  return `[${ch.symbol}${flagText}${altText}${fnText}]`;
}

export function exportChordsOverLyricsToChordPro(lyrics: string, chords: ChordAnchor[]): string {
  const sorted = [...chords].sort((a, b) => a.charIndex - b.charIndex);
  const byIndex = new Map<number, ChordAnchor[]>();
  const trailing: ChordAnchor[] = [];

  for (const ch of sorted) {
    if (ch.charIndex >= lyrics.length) {
      trailing.push(ch);
    } else {
      const idx = Math.max(0, ch.charIndex);
      const bucket = byIndex.get(idx) ?? [];
      bucket.push(ch);
      byIndex.set(idx, bucket);
    }
  }

  let out = '';
  for (let i = 0; i < lyrics.length; i++) {
    const bucket = byIndex.get(i);
    if (bucket) {
      for (const ch of bucket) {
        out += formatChordProToken(ch);
      }
    }
    out += lyrics[i];
  }

  if (trailing.length > 0) {
    out += ' ' + trailing.map(formatChordProToken).join(' ');
  }

  return out;
}

export function exportLineToChordPro(line: LyricLine): string {
  return exportChordsOverLyricsToChordPro(line.lyrics, line.chords);
}

export function exportSongToChordPro(song: Song): string {
  const out: string[] = [];
  out.push(`{title: ${song.title}}`);
  if (song.subtitle) out.push(`{subtitle: ${song.subtitle}}`);
  if (song.key) out.push(`{key: ${song.key}}`);
  if (song.timeSignature) out.push(`{time: ${song.timeSignature}}`);
  out.push('');

  for (const pass of song.passes) {
    out.push(`{comment: ${pass.label}}`);
    for (const sec of pass.sections) {
      const directive =
        sec.label.toLowerCase().includes('refrain') || sec.label.toLowerCase().includes('chorus')
          ? 'start_of_chorus'
          : 'start_of_verse';
      const endDirective = directive === 'start_of_chorus' ? 'end_of_chorus' : 'end_of_verse';
      out.push(`{${directive}: ${sec.label}}`);
      for (const line of sec.lines) {
        out.push(exportLineToChordPro(line));
        if (line.altChords && line.altChords.length > 0) {
          const altStr = exportChordsOverLyricsToChordPro(line.lyrics, line.altChords);
          out.push(`{alt_line: [${line.altLabel || 'Alt'}] :: ${altStr}}`);
        }
      }
      out.push(`{${endDirective}}`);
      out.push('');
    }
  }

  if (song.footnotes.length > 0) {
    for (const fn of song.footnotes) {
      out.push(`{comment: footnote ${fn.marker} = ${fn.text}}`);
    }
  }

  return out.join('\n').trim() + '\n';
}

export function validateAndImportSongJson(rawJson: string): Song {
  const parsed = JSON.parse(rawJson) as Partial<Song>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.passes)) {
    throw new Error('Invalid ChordSketch JSON: missing `passes` array.');
  }
  return {
    id: parsed.id || makeId('song'),
    title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : 'Imported Song',
    subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : undefined,
    key: typeof parsed.key === 'string' && parsed.key.trim() ? parsed.key : 'C Major',
    timeSignature: typeof parsed.timeSignature === 'string' ? parsed.timeSignature : '4/4',
    bpm: typeof parsed.bpm === 'number' ? parsed.bpm : 76,
    updatedAt: new Date().toISOString(),
    passes: parsed.passes.map((p) => ({
      id: p.id || makeId('pass'),
      label: p.label || 'PASS 1',
      keyOverride: p.keyOverride,
      sections: Array.isArray(p.sections)
        ? p.sections.map((s) => ({
            id: s.id || makeId('sec'),
            label: s.label || 'VERSE',
            lines: Array.isArray(s.lines)
              ? s.lines.map((l) => ({
                  id: l.id || makeId('line'),
                  lineNumber: l.lineNumber,
                  lyrics: typeof l.lyrics === 'string' ? l.lyrics : '',
                  chords: Array.isArray(l.chords)
                    ? l.chords.map((c) => ({
                        id: c.id || makeId('ch'),
                        symbol: String(c.symbol || ''),
                        ...(c.altSymbol ? { altSymbol: String(c.altSymbol) } : {}),
                        charIndex: Math.max(0, Number(c.charIndex) || 0),
                        ...(c.isPassing ? { isPassing: true } : {}),
                        ...(c.isHold ? { isHold: true } : {}),
                        ...(c.footnoteRef ? { footnoteRef: String(c.footnoteRef) } : {}),
                        ...(c.sheetNote ? { sheetNote: String(c.sheetNote) } : {}),
                        ...(typeof c.timeSec === 'number' && Number.isFinite(c.timeSec)
                          ? { timeSec: c.timeSec }
                          : {}),
                        ...(typeof c.durationSec === 'number' && Number.isFinite(c.durationSec)
                          ? { durationSec: c.durationSec }
                          : {}),
                        ...(Array.isArray(c.midiVoicing) && c.midiVoicing.length > 0
                          ? {
                              midiVoicing: c.midiVoicing
                                .map((n) => Number(n))
                                .filter((n) => Number.isFinite(n)),
                            }
                          : {}),
                      }))
                    : [],
                  ...(l.hasAltLane || (Array.isArray(l.altChords) && l.altChords.length > 0)
                    ? {
                        hasAltLane: true,
                        altLabel: l.altLabel ? String(l.altLabel) : 'Alt',
                        altChords: Array.isArray(l.altChords)
                          ? l.altChords.map((c) => ({
                              id: c.id || makeId('ch'),
                              symbol: String(c.symbol || ''),
                              ...(c.altSymbol ? { altSymbol: String(c.altSymbol) } : {}),
                              charIndex: Math.max(0, Number(c.charIndex) || 0),
                              ...(c.isPassing ? { isPassing: true } : {}),
                              ...(c.isHold ? { isHold: true } : {}),
                              ...(c.footnoteRef ? { footnoteRef: String(c.footnoteRef) } : {}),
                              ...(c.sheetNote ? { sheetNote: String(c.sheetNote) } : {}),
                            }))
                          : [],
                      }
                    : {}),
                }))
              : [],
          }))
        : [],
    })),
    footnotes: Array.isArray(parsed.footnotes)
      ? parsed.footnotes.map((f) => ({
          marker: String(f.marker || '*'),
          text: String(f.text || ''),
        }))
      : [],
  };
}

import { mkdir, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const execFileAsync = promisify(execFile);
const root = path.resolve(process.cwd(), 'sample', 'SZA');
await mkdir(root, { recursive: true });

function makeLyrics() {
  const lrc = [];
  const elrc = [];
  for (let i = 0; i < 30; i++) {
    const seconds = i * 2 + 1;
    const stamp = `00:${String(seconds).padStart(2, '0')}.00`;
    const wordStamp = `00:${String(seconds).padStart(2, '0')}.00`;
    const nextWord = `00:${String(seconds).padStart(2, '0')}.45`;
    const finalWord = `00:${String(seconds).padStart(2, '0')}.85`;
    lrc.push(`[${stamp}]Synthetic test lyric line ${i + 1}`);
    elrc.push(`[${stamp}]<${wordStamp}>Synthetic <${nextWord}>test <${finalWord}>line ${i + 1}`);
  }
  return { lrc: lrc.join('\\n') + '\\n', elrc: elrc.join('\\n') + '\\n' };
}

const lyrics = makeLyrics();
for (const [title, frequency] of [['Snooze', 440], ['Love Galore', 550]]) {
  const original = path.join(root, `SZA - ${title}.mp3`);
  const instrumental = path.join(root, `SZA - ${title} (Instrumental).mp3`);
  for (const [target, hz, suffix] of [[original, frequency, ''], [instrumental, frequency + 110, ' (Instrumental)']]) {
    await execFileAsync('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=65`,
      '-ac', '2', '-ar', '44100',
      '-c:a', 'libmp3lame', '-b:a', '128k',
      '-metadata', `title=${title}`,
      '-metadata', 'artist=SZA',
      '-metadata', `album=Yimzo Synthetic Test Fixtures`,
      '-metadata', `comment=Generated test audio`,
      target,
    ], { timeout: 30000 });
  }
  await writeFile(path.join(root, `SZA - ${title}.lrc`), lyrics.lrc, 'utf8');
  if (title === 'Snooze') {
    await writeFile(path.join(root, `SZA - ${title}.elrc.lrc`), lyrics.elrc, 'utf8');
  }
}
console.log('Generated synthetic test audio and lyric fixtures in sample/SZA');

// The parent's page, ported from the extension's popup (popup.js), plus folders and files that will not play.
const $ = id => document.getElementById(id);
const send = message => window.kidsLock.send(message);
const clock = time => new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' }).format(time);

let officialMax = 60;

function describe({ status, parent }) {
  const open = parent.until ? `مفتوح للكبار لحد ${clock(parent.until)}` : 'مفتوح للكبار لحد ما المشغّل يتقفل';
  if (status.state === 'session') return `${open}. الطفل فاضل له ${Math.ceil(status.minutesLeft)} دقيقة النهارده.`;
  if (status.state === 'night') return `${open}. دلوقتي وقت النوم، والفيديوهات ترجع ${clock(status.nextStart)}.`;
  return `${open}. وقت الطفل خلص النهارده، ويرجع ${clock(status.nextStart)}.`;
}

function showTotal() {
  const total = Number($('minutes').value);
  const over = total > officialMax;
  $('total').textContent = over
    ? `المجموع ${total} دقيقة، أكتر من الحد الرسمي (${officialMax} دقيقة في اليوم).`
    : `المجموع ${total} دقيقة في اليوم.`;
  $('total').classList.toggle('over', over);
}

async function refresh() {
  const data = await send({ type: 'status' });
  if (!data.parent) return data;
  officialMax = data.officialMax;
  $('state').textContent = describe(data);
  $('watched').textContent = `الطفل اتفرج النهارده: ${data.watchedToday} من ${data.plannedMinutes} دقيقة`;
  return data;
}

function item(text, button) {
  const li = document.createElement('li');
  const span = document.createElement('span');
  span.textContent = text;
  li.append(span);
  if (button) li.append(button);
  return li;
}

async function refreshLibrary() {
  const info = await send({ type: 'adultInfo' });
  if (!info.ok) return;
  $('folders').replaceChildren(...info.folders.map(path => {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'ghost';
    remove.textContent = 'شيله';
    remove.addEventListener('click', async () => {
      await send({ type: 'removeFolder', path });
      await refreshLibrary();
    });
    return item(path, remove);
  }));
  $('count').textContent = `فيه ${info.count} فيديو جاهز.`;
  const shown = info.videos.filter(v => v.shown).length;
  $('picking-note').textContent = info.picking
    ? `الطفل بيشوف ${shown} من ${info.count}. الفيديوهات الجديدة مش هتظهر له لحد ما تختارها. دوس على الفيديو عشان تظهره أو تخفيه.`
    : 'الطفل بيشوف كل الفيديوهات. دوس على أي فيديو عشان تخفيه، وساعتها هيظهر له اللي إنت مختاره بس.';
  $('show-all').hidden = !info.picking;
  $('videos').replaceChildren(...info.videos.map(v => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'thumb';
    button.setAttribute('aria-pressed', String(v.shown));
    const video = document.createElement('video');
    video.src = `kids-video://v/${v.id}#t=4`;
    video.preload = 'metadata';
    video.muted = true;
    const name = document.createElement('span');
    name.textContent = v.name;
    button.append(video, name);
    button.addEventListener('click', async () => {
      await send({ type: 'setFavourite', id: v.id, on: !v.shown });
      await refreshLibrary();
    });
    return button;
  }));
  $('old-section').hidden = !info.old.length;
  $('old').replaceChildren(...info.old.map(path => item(path)));
}

function fill({ minutes, lunch, nap, bedtime, wake }) {
  $('minutes').value = minutes;
  Object.entries({ lunch, nap, bedtime, wake }).forEach(([id, value]) => { $(id).value = value; });
  showTotal();
}

function failure(result) {
  if (result.errors) return result.errors[0];
  if (result.error === 'short') return 'كلمة السر لازم تكون 4 حروف أو أرقام على الأقل.';
  if (result.retryIn) return `استنى ${Math.ceil(result.retryIn / 1000)} ثانية وحاول تاني.`;
  return 'كلمة السر مش صح.';
}

function report(el, result, success) {
  el.textContent = result.ok ? success : failure(result);
  el.classList.toggle('error', !result.ok);
}

$('minutes').addEventListener('input', showTotal);
$('browse').addEventListener('click', () => send({ type: 'browse' }));
$('lock-now').addEventListener('click', () => send({ type: 'lockNow' }));
$('quit').addEventListener('click', () => send({ type: 'quit' }));
$('add-folder').addEventListener('click', async () => {
  await send({ type: 'addFolder' });
  await refreshLibrary();
});
$('show-all').addEventListener('click', async () => {
  await send({ type: 'showAll' });
  await refreshLibrary();
});
$('retry').addEventListener('click', async () => {
  await send({ type: 'retryBroken' });
  await refreshLibrary();
});

$('schedule-form').addEventListener('submit', async event => {
  event.preventDefault();
  const settings = {
    minutes: Number($('minutes').value),
    lunch: $('lunch').value, nap: $('nap').value, bedtime: $('bedtime').value, wake: $('wake').value,
  };
  const result = await send({ type: 'saveSettings', password: $('schedule-password').value, settings });
  $('schedule-password').value = '';
  report($('schedule-message'), result, 'اتحفظت المواعيد.');
  await refresh();
});

$('password-form').addEventListener('submit', async event => {
  event.preventDefault();
  const result = await send({ type: 'changePassword', current: $('current').value, next: $('next').value });
  $('current').value = '';
  $('next').value = '';
  report($('password-message'), result, 'اتغيرت كلمة السر.');
});

// ---- Default video player (Windows asks the parent to confirm it in Settings)

const DEFAULT_TEXT = {
  all: 'تمام: المشغّل هو اللي بيفتح كل الفيديوهات.',
  some: 'المشغّل بيفتح بعض أنواع الفيديو بس. كمّل الخطوات للباقي:',
  none: 'لسه: الفيديوهات بتفتح ببرنامج تاني.',
};

async function refreshDefault() {
  const result = await send({ type: 'defaultStatus' });
  const section = $('default-section');
  if (!result.ok || result.state === 'unsupported') {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  const done = result.state === 'all';
  section.classList.toggle('done', done);
  $('default-steps').hidden = done;
  const missing = result.state === 'some' ? ` (${result.missing.join(' ')})` : '';
  $('default-state').textContent = DEFAULT_TEXT[result.state] + missing;
}

$('open-defaults').addEventListener('click', async () => {
  const result = await send({ type: 'openDefaultApps' });
  if (!result.ok) $('default-state').textContent = 'مقدرتش أفتح الإعدادات. افتح Settings › Apps › Default apps بإيدك.';
});
// Coming back from Settings: check again.
addEventListener('focus', refreshDefault);
setInterval(refreshDefault, 5000);

fill((await refresh()).settings);
await refreshDefault();
if (location.hash === '#setup') $('default-section').scrollIntoView();
await refreshLibrary();
setInterval(refresh, 15000);

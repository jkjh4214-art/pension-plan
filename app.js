/* ==========================================================================
   연금플랜 — 화면 동작 (app.js)
   계산은 engine.js(PensionPlan)가 전담. 여기서는 입력·표시·공유만 다룬다.
   ========================================================================== */
(function () {
  'use strict';

  var E = window.PensionPlan;
  if (!E) return;

  var MAN = 10000;
  var MAX_MAN = 999999;
  var $ = function (id) { return document.getElementById(id); };

  var state = {
    mode: 'salary',
    salary: 5000 * MAN,
    composite: 3000 * MAN,
    useComposite: false,
    composite2: 4500 * MAN,
    pension: 0,
    irp: 0,
    isa: 0,
    isaTo: 'irp',
    isa60: true,
    isa3y: true,
    isaPrior: 0,
    isaAvailable: 0,
    capacity: null
  };

  var lastResult = null;

  /* ── 도우미 ───────────────────────────────────────────── */
  function digitsOnly(s) { return String(s == null ? '' : s).replace(/[^\d]/g, ''); }
  function toWon(s) {
    var d = digitsOnly(s);
    if (!d) return 0;
    var man = Math.min(Number(d), MAX_MAN);
    return man * MAN;
  }
  function toMan(n) { return E.comma(Math.round((Number(n) || 0) / MAN)); }
  function setText(id, v) { var el = $(id); if (el) el.textContent = v; }
  function setHTML(id, v) { var el = $(id); if (el) el.innerHTML = v; }
  function show(id, on) { var el = $(id); if (el) el.classList[on ? 'remove' : 'add']('hidden'); }
  function won(n) { return E.fmtWon(n); }
  function manwon(n) { return E.fmtManWon(n); }
  function val(id) { var el = $(id); return el ? el.value : ''; }
  function checked(id) { var el = $(id); return !!(el && el.checked); }

  /* ── 입력 읽기 ───────────────────────────────────────── */
  function readInputs() {
    state.mode = val('mode') === 'composite' ? 'composite' : 'salary';
    state.salary = toWon(val('salary'));
    state.composite = toWon(val('composite'));
    state.useComposite = checked('use-composite');
    state.composite2 = toWon(val('composite2'));
    state.pension = toWon(val('pension'));
    state.irp = toWon(val('irp'));
    state.isa = toWon(val('isa'));
    state.isaTo = val('isa-to') === 'pension' ? 'pension' : 'irp';
    state.isa60 = checked('isa-60');
    state.isa3y = checked('isa-3y');
    state.isaPrior = toWon(val('isa-prior'));
    state.isaAvailable = toWon(val('isa-available'));
    var capRaw = digitsOnly(val('capacity'));
    state.capacity = capRaw === '' ? null : Number(capRaw) * MAN;

    show('salary-field', state.mode === 'salary');
    show('composite-field', state.mode === 'composite');
    show('use-composite-toggle', state.mode === 'salary');
    show('composite-sub', state.mode === 'salary' && state.useComposite);
  }

  function writeInputs() {
    if ($('mode')) $('mode').value = state.mode;
    if ($('salary')) $('salary').value = toMan(state.salary);
    if ($('composite')) $('composite').value = toMan(state.composite);
    if ($('use-composite')) $('use-composite').checked = state.useComposite;
    if ($('composite2')) $('composite2').value = toMan(state.composite2);
    if ($('pension')) $('pension').value = toMan(state.pension);
    if ($('irp')) $('irp').value = toMan(state.irp);
    if ($('isa')) $('isa').value = toMan(state.isa);
    if ($('isa-to')) $('isa-to').value = state.isaTo;
    if ($('isa-60')) $('isa-60').checked = state.isa60;
    if ($('isa-3y')) $('isa-3y').checked = state.isa3y;
    if ($('isa-prior')) $('isa-prior').value = toMan(state.isaPrior);
    if ($('isa-available')) $('isa-available').value = toMan(state.isaAvailable);
    if ($('capacity')) $('capacity').value = state.capacity === null ? '' : toMan(state.capacity);

    show('salary-field', state.mode === 'salary');
    show('composite-field', state.mode === 'composite');
    show('use-composite-toggle', state.mode === 'salary');
    show('composite-sub', state.mode === 'salary' && state.useComposite);
  }

  function toEngineInput() {
    var compositeIncome = state.mode === 'composite'
      ? state.composite
      : (state.useComposite ? state.composite2 : 0);
    return {
      mode: state.mode,
      grossSalary: state.salary,
      compositeIncome: compositeIncome,
      useComposite: state.mode === 'composite' ? true : state.useComposite,
      pension: state.pension,
      irp: state.irp,
      isa: state.isa,
      isaTo: state.isaTo,
      isaWithin60: state.isa60,
      isaOver3Years: state.isa3y,
      isaPriorExtra: state.isaPrior,
      isaAvailable: state.isaAvailable,
      taxCapacity: state.capacity
    };
  }

  /* ── 12/31까지 남은 날 ────────────────────────────────── */
  function daysLeft() {
    try {
      var now = new Date();
      var year = now.getFullYear();
      var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var end = new Date(year, 11, 31);
      var diff = Math.round((end - today) / 86400000);
      return { year: year, days: diff };
    } catch (e) {
      return { year: 2026, days: null };
    }
  }

  function renderDeadline() {
    var d = daysLeft();
    var txt = '12/31';
    if (d.days !== null) {
      txt = d.days > 0 ? 'D-' + d.days + '일' : '마감';
      if (d.days > 0) txt = '12/31 · D-' + d.days;
    }
    setText('days-left', txt);
    setText('todo-asof', d.days !== null ? '12/31까지 ' + Math.max(0, d.days) + '일' : 'D-day');
  }

  /* ── 화면 그리기 ─────────────────────────────────────── */
  function render() {
    var res = E.assess(toEngineInput());
    lastResult = res;
    var c = res.contrib;
    var rec = res.recommend;
    var rate = res.rate;

    /* 추천 배너 */
    var box = $('rec-box');
    if (box) box.classList[rec.hasRoom ? 'remove' : 'add']('done');
    setText('rec-tag', rec.hasRoom ? '12/31 추천' : '한도 확인');

    if (rec.hasRoom) {
      var parts = [];
      if (rec.pension > 0) parts.push('연금저축 ' + toMan(rec.pension) + '만원');
      if (rec.irp > 0) parts.push('IRP ' + toMan(rec.irp) + '만원');
      var who = parts.join(' + ');
      var target = state.capacity === null ? rec.amount : rec.usefulAmount;
      setHTML('rec-title',
        '12/31까지 ' + who + ' 추가 납입하면 <b>' + won(rec.extraCredit) + '</b> 더 환급');
      var sub = '공제 대상이 ' + manwon(c.credited) + ' → ' + manwon(c.credited + target) +
        '으로 늘고, ' + rate.rateText + ' 적용 시 세액공제가 ' + won(c.appliedCredit) + ' → ' +
        won(c.appliedCredit + rec.extraCredit) + '이 됩니다.';
      if (rec.limitedByTax) {
        sub += ' 낼 세액이 모자라 실제로는 ' + manwon(rec.usefulAmount) + '까지만 넣어도 효과가 같습니다.';
      }
      if (rec.cappedByAnnual) {
        sub += ' 연금계좌 일반 납입한도 1,800만원에 걸려 추천액이 줄었습니다.';
      }
      setHTML('rec-text', sub);
      setText('rec-foot', (state.capacity === null
        ? '공제에 쓸 세액(결정세액)을 모르면 계산상 최대치입니다. 낼 세금이 적으면 실제 환급은 줄어듭니다.'
        : '입력한 결정세액 ' + won(state.capacity) + ' 한도 안에서 계산했습니다.') +
        (c.isa > 0 ? ' ISA 전환 ' + manwon(c.isa) + '은 ' + c.isaToLabel + '로 반영했습니다.' : ''));
    } else {
      setText('rec-title', '지금 한도에서는 추가 납입해도 세액공제가 늘지 않습니다');
      var why = [];
      if (c.baseCredited >= E.RULES.combinedCap) why.push('기본 한도 900만원을 이미 채웠습니다');
      if (c.overAnnualCap) why.push('연금계좌 일반 납입한도 1,800만원을 넘었습니다');
      if (c.taxHeadroom !== null && c.taxHeadroom <= 0) why.push('공제에 쓸 세액이 이미 다 쓰였습니다');
      if (!why.length) why.push('남은 한도가 없습니다');
      setHTML('rec-text', why.join(' · ') + '. 내년 1월 1일부터 새 한도가 생기지만, 그 전에 올해 납입액을 다시 확인해 보세요.');
      setText('rec-foot', c.uncredited > 0
        ? '공제되지 않은 납입액 ' + manwon(c.uncredited) + '은 과세제외 원금으로 적립됩니다.'
        : '내년 1월 1일부터 2027년 귀속 새 한도(연금저축 600만원 · 합산 900만원)가 적용됩니다.');
    }

    /* KPI */
    setText('kpi-credited', manwon(c.credited));
    setText('kpi-credited-foot', '기본 ' + manwon(c.baseCredited) +
      (c.isaExtra > 0 ? ' + ISA ' + manwon(c.isaExtra) : '') + ' · 한도 1,200만원');
    setText('kpi-credit', won(c.taxCapacity === null ? c.creditAmount : c.appliedCredit));
    setText('kpi-credit-foot', c.taxCapacity === null
      ? '지방소득세 포함 · 계산상 최대'
      : '결정세액 ' + won(c.taxCapacity) + ' 반영');
    setText('kpi-rate', rate.rateText);
    setText('kpi-rate-foot', rate.filing + ' · ' + rate.basisLabel + ' ' + manwon(rate.basisAmount));
    var room = Math.max(0, E.RULES.combinedCap - c.baseCredited);
    setText('kpi-room', manwon(room));
    setText('kpi-room-foot', '900만원 중 · 연금저축 여유 ' +
      manwon(Math.max(0, E.RULES.pensionCap - c.pensionCounted)));

    setText('calc-tag', rate.filing + ' · ' + rate.rateText);

    /* 계산 내역 */
    var rows = [];
    rows.push(['총납입액', manwon(c.totalIn), '연금저축+IRP' + (c.isa > 0 ? '+ISA 전환' : '')]);
    rows.push(['연금저축 반영액', manwon(c.pensionTotal), c.isaTo === 'pension' && c.isa > 0 ? 'ISA 전환 포함' : '600만원 한도']);
    rows.push(['연금저축 공제 대상', manwon(c.pensionCounted), '최대 600만원']);
    rows.push(['IRP·DC 반영액', manwon(c.irpTotal), '본인 추가납입분']);
    rows.push(['기본 공제 대상', manwon(c.baseCredited), '합산 한도 900만원']);
    if (c.isa > 0) {
      rows.push(['ISA 전환금액', manwon(c.isa), c.isaToLabel + '로 전환']);
      rows.push(['ISA 추가한도', manwon(c.isaExtra), '전환액 10% · 최대 300만원']);
    }
    rows.push(['공제 대상 합계', manwon(c.credited), '기본+ISA 추가']);
    rows.push(['소득세 공제', won(c.incomeTax), '대상액 × ' + rate.taxRate + '%']);
    rows.push(['지방소득세 공제', won(c.localTax), '소득세의 10%']);
    rows.push(['세액공제 합계', won(c.creditAmount), rate.rateText + ' 실효']);
    if (c.taxCapacity !== null) {
      rows.push(['결정세액 한도', won(c.taxCapacity), c.taxShortfall > 0 ? '초과 ' + won(c.taxShortfall) : '여력 충분']);
      rows.push(['실제 적용 공제', won(c.appliedCredit), '']);
    }
    if (c.uncredited > 0) rows.push(['공제되지 않는 납입', manwon(c.uncredited), '과세제외 원금']);

    var totalIdx = [];
    rows.forEach(function (r, i) {
      if (r[0] === '공제 대상 합계' || r[0] === '세액공제 합계' || r[0] === '실제 적용 공제') totalIdx.push(i);
    });
    setHTML('stmt-body', rows.map(function (r, i) {
      var cls = totalIdx.indexOf(i) >= 0 ? ' class="total"' : '';
      var sub = (r[0] === '연금저축 공제 대상' || r[0] === 'ISA 추가한도' ||
        r[0] === '소득세 공제' || r[0] === '지방소득세 공제') ? ' class="sub"' : '';
      return '<tr' + cls + '><td' + (cls ? '' : sub) + '>' + r[0] + '</td>' +
        '<td class="num">' + r[1] + '</td><td class="num">' + r[2] + '</td></tr>';
    }).join(''));

    setText('stmt-note', '연금저축 600만원 · 연금저축+IRP 900만원 · ISA 전환 추가 300만원. ' +
      '소득세는 대상액 × ' + rate.taxRate + '%에서 원 미만을 버리고, 지방소득세는 그 소득세의 10%입니다.');

    /* 한도 사용률 */
    var bars = [
      { label: '연금저축 600', value: c.pensionCounted, cap: E.RULES.pensionCap, cls: '' },
      { label: '합산 900', value: c.baseCredited, cap: E.RULES.combinedCap, cls: '' },
      { label: 'ISA 추가 300', value: c.isaExtra, cap: E.RULES.isaCap, cls: 'isa' }
    ];
    setHTML('bars', bars.map(function (b) {
      var pct = b.cap > 0 ? Math.round(b.value / b.cap * 100) : 0;
      if (pct > 100) pct = 100;
      return '<div class="bar-row ' + b.cls + '"><span>' + b.label + '만원</span>' +
        '<span class="bar-track"><span class="bar-fill" style="width:' + pct + '%"></span></span>' +
        '<b>' + manwon(b.value) + ' / ' + manwon(b.cap) + '</b></div>';
    }).join(''));

    /* 경고·안내 박스 */
    var warns = [];
    if (c.taxShortfall > 0) {
      warns.push('<span class="cl-title">결정세액이 모자랍니다</span>계산상 공제 ' + won(c.creditAmount) +
        ' 중 ' + won(c.taxShortfall) + '은 적용되지 않습니다. 결정세액을 기준으로 다시 계산했고, 남는 금액은 전환 특례로 다음 해로 넘길 수 있습니다.');
    }
    if (c.isa > 0 && !c.within60) {
      warns.push('<span class="cl-title">ISA 전환 60일 기한을 넘겼습니다</span>추가한도 ' +
        manwon(c.isaExtraRoom) + '을 받지 못합니다. 만기일(또는 3년 경과 해지일)부터 60일 안에 납입해야 합니다.');
    }
    if (c.isa > 0 && !c.over3) {
      warns.push('<span class="cl-title">ISA 3년 미경과</span>의무가입 3년을 채우지 않으면 전환으로 보지 않고, 그 전 해지 시 받은 세제혜택이 추징됩니다.');
    }
    if (c.isa > 0 && c.isaTo === 'pension' && c.pensionTrimmed > 0 && c.isaExtra > 0) {
      warns.push('<span class="cl-title">연금저축으로 받아 600만원 한도에 걸렸습니다</span>같은 금액을 IRP로 받으면 공제 대상이 최대 ' +
        manwon(c.credited + 3000000) + '까지 늘 수 있습니다. 이미 입금했다면 다음 전환 때 참고하세요.');
    }
    if (c.overAnnualCap) {
      warns.push('<span class="cl-title">일반 납입한도 1,800만원 초과</span>연금계좌 일반 납입은 연 1,800만원까지입니다. 초과분은 실제로 처리되지 않을 수 있으니 금융회사에 확인하세요.');
    }
    if (warns.length) {
      show('warn-box', true);
      setHTML('warn-box', warns.join('<br><br>'));
    } else {
      show('warn-box', false);
      setHTML('warn-box', '');
    }

    setHTML('notes', res.notes.map(function (n) { return '<li>' + n + '</li>'; }).join(''));

    var out = $('summary-out');
    if (out) out.value = E.summaryText(res, { url: shareUrl() });

    renderDeadline();
    drawCard(res);
    updateUrl();
  }

  /* ── URL ──────────────────────────────────────────────── */
  var PARAMS = [
    ['md', 'mode', 's'], ['sl', 'salary', 'm'], ['cp', 'composite', 'm'], ['c2', 'composite2', 'm'],
    ['uc', 'useComposite', 'b'], ['pn', 'pension', 'm'], ['ip', 'irp', 'm'],
    ['is', 'isa', 'm'], ['it', 'isaTo', 's'], ['i6', 'isa60', 'b'], ['i3', 'isa3y', 'b'],
    ['pr', 'isaPrior', 'm'], ['ia', 'isaAvailable', 'm'], ['ca', 'capacity', 'c']
  ];

  function encodeState() {
    var p = [];
    PARAMS.forEach(function (k) {
      var v = state[k[1]];
      if (k[2] === 'm') p.push(k[0] + '=' + Math.round((v || 0) / MAN));
      else if (k[2] === 'b') p.push(k[0] + '=' + (v ? 1 : 0));
      else if (k[2] === 'c') { if (v !== null) p.push(k[0] + '=' + Math.round(v / MAN)); }
      else p.push(k[0] + '=' + v);
    });
    return '?' + p.join('&');
  }

  function shareUrl() {
    try { return location.origin + location.pathname + encodeState(); } catch (e) { return ''; }
  }

  function updateUrl() {
    try { history.replaceState(null, '', location.pathname + encodeState()); } catch (e) { /* file:// 등 */ }
  }

  function loadFromUrl() {
    var q = String((typeof location !== 'undefined' && location.search) || '');
    if (!q || q.length < 2) return;
    var map = {};
    q.replace(/^\?/, '').split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (p[0]) map[p[0]] = decodeURIComponent(p[1] || '');
    });
    PARAMS.forEach(function (k) {
      if (map[k[0]] === undefined) return;
      var raw = map[k[0]];
      if (k[2] === 'm') state[k[1]] = (Number(raw) || 0) * MAN;
      else if (k[2] === 'b') state[k[1]] = raw === '1';
      else if (k[2] === 'c') state[k[1]] = raw === '' ? null : (Number(raw) || 0) * MAN;
      else state[k[1]] = raw;
    });
    if (state.mode !== 'composite') state.mode = 'salary';
    if (state.isaTo !== 'pension') state.isaTo = 'irp';
  }

  /* ── 결과 카드 (Canvas PNG) ───────────────────────────── */
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawCard(res) {
    var cv = $('card-canvas');
    if (!cv || !cv.getContext) return;
    var ctx = cv.getContext('2d');
    if (!ctx) return;
    var W = 1080, H = 1350;
    var F = '"Pretendard","Apple SD Gothic Neo","Malgun Gothic",sans-serif';
    var c = res.contrib;
    var rec = res.recommend;
    var rate = res.rate;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#f5f7f5';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#e8f2ec';
    ctx.beginPath(); ctx.arc(930, 110, 255, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#2f6b4f';
    roundRect(ctx, 64, 64, 68, 68, 20); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 38px ' + F;
    ctx.fillText('연', 84, 112);

    ctx.fillStyle = '#1b2620';
    ctx.font = '800 34px ' + F;
    ctx.fillText('연금플랜', 150, 108);
    ctx.fillStyle = '#68776d';
    ctx.font = '600 19px ' + F;
    ctx.fillText('연금저축 · IRP · ISA 세액공제 · 2026년 귀속', 150, 136);

    ctx.fillStyle = '#1f4a36';
    ctx.font = '800 44px ' + F;
    ctx.fillText('예상 세액공제', 64, 232);

    ctx.fillStyle = '#b45309';
    ctx.font = '800 62px ' + F;
    ctx.fillText(won(c.taxCapacity === null ? c.creditAmount : c.appliedCredit), 64, 306);

    ctx.fillStyle = '#39473f';
    ctx.font = '500 24px ' + F;
    ctx.fillText(rate.filing + ' · ' + rate.basisLabel + ' ' + manwon(rate.basisAmount) +
      ' · 공제율 ' + rate.rateText, 64, 356);

    var cards = [
      ['공제 대상 납입액', manwon(c.credited), '기본 ' + manwon(c.baseCredited)],
      ['연금저축', manwon(c.pensionIn), '공제 반영 ' + manwon(c.pensionCounted)],
      ['IRP·ISA', manwon(c.irpIn + (c.isaTo === 'irp' ? c.isa : 0)), c.isa > 0 ? 'ISA ' + manwon(c.isa) + ' 포함' : '본인 추가납입']
    ];
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, 64, 396, 952, 232, 24); ctx.fill();
    ctx.strokeStyle = '#e0e6e0'; ctx.lineWidth = 2;
    roundRect(ctx, 64, 396, 952, 232, 24); ctx.stroke();

    cards.forEach(function (card, i) {
      var x = 100 + i * 312;
      ctx.fillStyle = '#68776d';
      ctx.font = '600 20px ' + F;
      ctx.fillText(card[0], x, 444);
      ctx.fillStyle = i === 0 ? '#1f4a36' : '#1b2620';
      ctx.font = '800 34px ' + F;
      ctx.fillText(card[1], x, 502);
      ctx.fillStyle = '#68776d';
      ctx.font = '500 19px ' + F;
      ctx.fillText(card[2], x, 544);
    });

    ctx.fillStyle = rec.hasRoom ? '#1f4a36' : '#a36a12';
    ctx.font = '800 29px ' + F;
    var line;
    if (rec.hasRoom) {
      var parts = [];
      if (rec.pension > 0) parts.push('연금저축 ' + toMan(rec.pension) + '만');
      if (rec.irp > 0) parts.push('IRP ' + toMan(rec.irp) + '만');
      line = '12/31까지 ' + parts.join(' + ') + ' 더 → ' + won(rec.extraCredit);
    } else {
      line = '올해 한도 소진 · 추가 납입해도 공제 불변';
    }
    ctx.fillText(line, 64, 690);

    ctx.fillStyle = '#1b2620';
    ctx.font = '800 27px ' + F;
    ctx.fillText('계산 내역', 64, 758);

    var rows = [
      ['공제 대상 합계', manwon(c.credited)],
      ['소득세 공제 (' + rate.taxRate + '%)', won(c.incomeTax)],
      ['지방소득세 (10%)', won(c.localTax)],
      ['세액공제 합계', won(c.creditAmount)],
      ['공제되지 않는 납입', manwon(c.uncredited)]
    ];
    rows.forEach(function (r, i) {
      var y = 806 + i * 46;
      ctx.fillStyle = '#68776d';
      ctx.font = '500 22px ' + F;
      ctx.fillText(r[0], 64, y);
      ctx.fillStyle = i === 3 ? '#1f4a36' : '#1b2620';
      ctx.font = '700 22px ' + F;
      ctx.fillText(r[1], 640, y);
    });

    ctx.strokeStyle = '#e0e6e0';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(64, 1096); ctx.lineTo(1016, 1096); ctx.stroke();
    ctx.fillStyle = '#39473f';
    ctx.font = '500 21px ' + F;
    ctx.fillText('2026년 귀속 · 연금저축 600만 · 합산 900만 · ISA 전환 최대 1,200만원', 64, 1140);
    ctx.fillStyle = '#68776d';
    ctx.font = '500 20px ' + F;
    ctx.fillText('실제 환급액은 결정세액과 기납부세액에 따라 달라집니다. 국세청 126.', 64, 1176);
    ctx.fillStyle = '#9aa89f';
    ctx.font = '500 19px ' + F;
    ctx.fillText('jkjh4214-art.github.io/pension-plan', 64, 1212);
  }

  /* ── 공유 동작 ────────────────────────────────────────── */
  var SHARE_DEFAULT = '이미지는 휴대폰 갤러리·PC 다운로드 폴더에 저장됩니다. 공유 링크에는 조건 숫자만 담기고 이름·주민등록번호는 담기지 않습니다.';

  function flash(msg) {
    var el = $('share-msg');
    if (!el) return;
    el.textContent = msg;
    el.style.color = 'var(--accent-deep)';
    clearTimeout(flash._t);
    flash._t = setTimeout(function () {
      el.style.color = '';
      el.textContent = SHARE_DEFAULT;
    }, 4000);
  }

  function copyText(text) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        resolve();
      } catch (e) { reject(e); }
    });
  }

  function cardFileName() {
    var tag = lastResult ? lastResult.rate.rateText.replace('%', '') : '16.5';
    return '연금플랜-세액공제-' + tag + '%.png';
  }

  function canShareFiles() {
    try {
      if (!navigator || !navigator.canShare || typeof File !== 'function') return false;
      var probe = new File([new Blob([new Uint8Array(1)])], 'x.png', { type: 'image/png' });
      return !!navigator.canShare({ files: [probe] });
    } catch (e) { return false; }
  }

  function saveCard(done) {
    var cv = $('card-canvas');
    if (!cv) return;
    var name = cardFileName();
    var fail = function () { flash('이미지 저장이 막혔습니다. 화면을 캡처해 주세요.'); };
    if (cv.toBlob) {
      cv.toBlob(function (blob) {
        if (!blob) { fail(); return; }
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        if (done) done(name);
      }, 'image/png');
      return;
    }
    try {
      var data = cv.toDataURL('image/png');
      var a2 = document.createElement('a');
      a2.href = data;
      a2.download = name;
      document.body.appendChild(a2);
      a2.click();
      document.body.removeChild(a2);
      if (done) done(name);
    } catch (e) { fail(); }
  }

  function bindShare() {
    var copyBtn = $('btn-copy');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      if (!lastResult) return;
      copyText(E.summaryText(lastResult, { url: shareUrl() }))
        .then(function () { flash('결과 요약을 복사했습니다. 카카오톡·메모에 붙여 넣으세요.'); })
        .catch(function () { flash('복사가 막혔습니다. 아래 요약문을 길게 눌러 복사하세요.'); });
    });

    var pngBtn = $('btn-png');
    if (pngBtn) pngBtn.addEventListener('click', function () {
      saveCard(function (name) { flash('결과 이미지를 저장했습니다. (' + name + ')'); });
    });

    var shareBtn = $('btn-share');
    if (shareBtn) {
      if (canShareFiles()) shareBtn.hidden = false;
      shareBtn.addEventListener('click', function () {
        var cv = $('card-canvas');
        if (!cv || !cv.toBlob) return;
        cv.toBlob(function (blob) {
          if (!blob) return;
          var file = new File([blob], cardFileName(), { type: 'image/png' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            navigator.share({
              files: [file],
              title: '연금플랜 — 연금저축·IRP·ISA 세액공제',
              text: lastResult ? E.summaryText(lastResult, { url: shareUrl() }) : '연금플랜'
            }).catch(function () {});
          } else {
            saveCard(function (name) { flash('공유가 안 되는 브라우저라 이미지로 저장했습니다. (' + name + ')'); });
          }
        }, 'image/png');
      });
    }

    var linkBtn = $('btn-link');
    if (linkBtn) linkBtn.addEventListener('click', function () {
      copyText(shareUrl())
        .then(function () { flash('조건 링크를 복사했습니다.'); })
        .catch(function () { flash('링크 복사가 막혔습니다. 주소창의 주소를 복사하세요.'); });
    });
  }

  /* ── 입력 이벤트 ──────────────────────────────────────── */
  function bindInputs() {
    var ids = ['mode', 'salary', 'composite', 'use-composite', 'composite2', 'pension', 'irp',
      'isa', 'isa-to', 'isa-60', 'isa-3y', 'isa-prior', 'isa-available', 'capacity'];
    ids.forEach(function (id) {
      var el = $(id);
      if (!el || !el.addEventListener) return;
      el.addEventListener('input', onInput);
      el.addEventListener('change', onInput);
    });

    var quickBtns = document.querySelectorAll('[data-set]');
    if (quickBtns && quickBtns.forEach) quickBtns.forEach(function (b) {
      b.addEventListener('click', function () {
        var target = b.getAttribute('data-set');
        var v = b.getAttribute('data-val');
        var el = $(target);
        if (el) el.value = E.comma(Number(v));
        markOn(b);
        onInput();
      });
    });
  }

  function markOn(btn) {
    var group = btn.parentNode;
    if (!group || !group.querySelectorAll) return;
    group.querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); });
    btn.classList.add('on');
  }

  var renderTimer = null;
  function onInput() {
    readInputs();
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 60);
  }

  /* ── 시작 ─────────────────────────────────────────────── */
  function init() {
    loadFromUrl();
    writeInputs();
    readInputs();
    bindInputs();
    bindShare();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.PensionPlanApp = { state: state, render: render, shareUrl: shareUrl, encodeState: encodeState };
})();

/* ==========================================================================
   연금플랜 PensionPlan — 계산 엔진 (engine.js)
   대상: 2026년 귀속 연금계좌 세액공제(연금저축·IRP·ISA 만기전환) 시뮬레이션
   근거(2026-12-15 확인):
     · 소득세법 제59조의3(연금계좌세액공제) [시행 2026.7.1., 법률 제21221호]
       ① 납입액의 12%. 종합소득금액 4,500만원 이하(근로소득만 있으면 총급여 5,500만원 이하)는 15%
          단서: 연금저축계좌 납입액 중 연 600만원 초과분은 없는 것으로,
                연금저축 600만원 이내 + 퇴직연금계좌 납입액 합계 연 900만원 초과분은 없는 것으로 본다
       ③ ISA 계약기간 만료 후 대통령령 방법으로 연금계좌에 납입한 금액(전환금액)은 그 과세기간 납입액에 포함
       ④ 전환금액의 10% 또는 300만원(직전 과세기간과 걸쳐 납입하면 300만원 − 직전 적용액) 중 적은 금액을
          기본 한도 적용액에 더한 금액을 초과하는 금액은 없는 것으로 본다
     · 소득세법 시행령 제118조의2 제3항: 전환금액은 ISA 계약기간 만료일부터 60일 이내 납입분
     · 소득세법 시행령 제40조의2 제2항 제1호: 연금계좌 납입한도 = 연 1,800만원 + 전환금액(만기잔액 한도)
          (직전 과세기간과 걸쳐 납입하면 만기잔액 − 직전 과세기간 납입액이 한도)
     · 조세특례제한법 제91조의18: ISA 의무가입 3년, 총납입한도 1억원, 중도해지 추징
     · 소득세법 제61조 제3항: 감면·세액공제 합계가 산출세액을 초과하면 그 초과분은 없는 것으로 봄
     · 지방소득세: 소득세법 제103조의3 — 소득세액의 10%
   계산 방식: 소득세 = floor(대상액 × 15% 또는 12%), 지방소득세 = floor(소득세 × 10%)
              → 지방소득세 포함 실효 공제율 16.5% / 13.2% (표시용)
   의존성 없음. 브라우저(window.PensionPlan)와 Node(module.exports) 모두 동작.
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PensionPlan = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------------
     RULES — 2026년 귀속 확정 기준
     ------------------------------------------------------------------------ */
  var RULES = {
    version: '2026.12',
    asOf: '2026-12-15',
    year: 2026,
    deadline: '2026-12-31',
    basis: '2026년 귀속 소득세법 제59조의3 · 시행령 제118조의2·제40조의2',

    // ① 공제율 (소득세 / 지방소득세 포함 실효율)
    taxRateLow: 15,          // 소득세 15% (총급여 5,500만 이하 · 종합소득 4,500만 이하)
    taxRateHigh: 12,         // 소득세 12% (초과)
    localRate: 10,           // 지방소득세 = 소득세의 10%
    effRateLow: 16.5,        // 15% × 1.1 (표시용)
    effRateHigh: 13.2,       // 12% × 1.1 (표시용)

    // ② 소득 구분 기준액
    salaryThreshold: 55000000,    // 총급여 5,500만원
    compositeThreshold: 45000000, // 종합소득금액 4,500만원

    // ③ 납입·공제 한도
    pensionCap: 6000000,      // 연금저축 단독 세액공제 한도
    combinedCap: 9000000,     // 연금저축 + 퇴직연금(IRP·DC) 합산 한도
    contributionCap: 18000000, // 연금계좌 일반 납입한도(연 1,800만원, 전환금액 별도)

    // ④ ISA 만기 전환
    isaRate: 10,              // 전환금액의 10%
    isaCap: 3000000,          // 최대 300만원 (직전 과세기간 적용액 차감)
    isaDeadlineDays: 60,      // 만기일부터 60일 이내
    isaMinYears: 3,           // 의무가입 3년

    // ⑤ 해지·수령 과세 (안내용)
    withdraw: {
      pension55: 5.5,   // 연금수령 55~69세 (지방소득세 포함)
      pension70: 4.4,   // 70~79세
      pension80: 3.3,   // 80세 이상
      other: 16.5       // 연금외수령 기타소득세 (지방소득세 포함)
    }
  };

  /* ------------------------------------------------------------------------
     유틸 (모든 금액은 원 단위 정수, 부동소수 오차를 피하려 정수 연산만 사용)
     ------------------------------------------------------------------------ */
  function num(v) {
    var n = Number(v);
    if (!isFinite(n) || n < 0) return 0;
    return Math.round(n);
  }
  /** 정수 백분율 연산: floor(amount × pct ÷ 100) */
  function pctOf(amount, pct) {
    var a = num(amount);
    return Math.floor(a * pct / 100);
  }
  function clamp(v, lo, hi) {
    if (v < lo) return lo;
    if (v > hi) return hi;
    return v;
  }
  function comma(n) {
    var s = String(Math.round(Number(n) || 0));
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtWon(n) { return comma(n) + '원'; }

  /** 만원 단위 표기: 1485000 → "148만 5,000원", 9000000 → "900만원" */
  function fmtManWon(n) {
    var v = Math.round(Number(n) || 0);
    var sign = v < 0 ? '-' : '';
    v = Math.abs(v);
    var man = Math.floor(v / 10000);
    var rest = v % 10000;
    if (man === 0) return sign + comma(rest) + '원';
    if (rest === 0) return sign + comma(man) + '만원';
    return sign + comma(man) + '만 ' + comma(rest) + '원';
  }
  function fmtMan(n) {
    var v = Math.round(Number(n) || 0);
    var man = Math.round(v / 1000) / 10;
    var s = man.toFixed(1).split('.');
    var ip = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (s[1] === '0' ? ip : ip + '.' + s[1]) + '만원';
  }
  function bool(v) {
    return v === true || v === 'true' || v === 1 || v === '1' || v === 'on' || v === 'y';
  }

  /* ------------------------------------------------------------------------
     ① 공제율 판정 — 연말정산(총급여) / 종합소득세(종합소득금액)
     ------------------------------------------------------------------------ */
  /**
   * incomeBasis(input)
   * input.mode: 'salary' | 'composite'
   * input.grossSalary: 총급여(원)             — salary 모드
   * input.compositeIncome: 종합소득금액(원)   — composite 모드, 또는 salary 모드에서 useComposite=true
   * input.useComposite: salary 모드에서 근로 외 소득이 있어 종합소득금액으로 판정할 때 true
   */
  function incomeBasis(input) {
    input = input || {};
    var mode = input.mode === 'composite' ? 'composite' : 'salary';
    var gross = num(input.grossSalary);
    var composite = num(input.compositeIncome);
    var useComposite = mode === 'composite' || bool(input.useComposite);
    var low, threshold, basisAmount, basisLabel;

    if (useComposite) {
      threshold = RULES.compositeThreshold;
      basisAmount = composite;
      low = composite <= threshold;
      basisLabel = '종합소득금액';
    } else {
      threshold = RULES.salaryThreshold;
      basisAmount = gross;
      low = gross <= threshold;
      basisLabel = '총급여';
    }

    var taxRate = low ? RULES.taxRateLow : RULES.taxRateHigh;
    var effRate = low ? RULES.effRateLow : RULES.effRateHigh;

    return {
      mode: mode,
      useComposite: useComposite,
      grossSalary: gross,
      compositeIncome: composite,
      basisAmount: basisAmount,
      basisLabel: basisLabel,
      threshold: threshold,
      low: low,
      taxRate: taxRate,
      effRate: effRate,
      rateText: low ? '16.5%' : '13.2%',
      filing: useComposite ? '종합소득세' : '연말정산',
      detail: basisLabel + ' ' + fmtManWon(basisAmount) + ' — 기준 ' + fmtManWon(threshold) +
        (low ? ' 이하' : ' 초과') + ' → 소득세 ' + taxRate + '% + 지방소득세 ' +
        (effRate - taxRate).toFixed(1) + '%'
    };
  }

  /* ------------------------------------------------------------------------
     ② 납입액 → 세액공제 대상액
     ------------------------------------------------------------------------ */
  /**
   * contributions(input)
   * input.pension: 연금저축(개인연금) 납입액
   * input.irp: IRP·DC 본인 추가납입액
   * input.isa: ISA 만기 전환금액
   * input.isaTo: 'irp' | 'pension'  (전환 받는 계좌, 기본 irp)
   * input.isaWithin60: 만기일부터 60일 이내 납입 여부 (기본 true)
   * input.isaOver3Years: ISA 의무가입 3년 경과 여부 (기본 true)
   * input.isaPriorExtra: 같은 ISA 전환액으로 직전 과세기간에 적용받은 추가한도
   * input.taxCapacity: 공제에 쓸 수 있는 세액(결정세액 상한, 원). 없으면 null
   */
  function contributions(input) {
    input = input || {};
    var rate = incomeBasis(input);

    var pensionIn = num(input.pension);
    var irpIn = num(input.irp);
    var isa = num(input.isa);
    var isaTo = input.isaTo === 'pension' ? 'pension' : 'irp';
    var within60 = input.isaWithin60 === undefined ? true : bool(input.isaWithin60);
    var over3 = input.isaOver3Years === undefined ? true : bool(input.isaOver3Years);
    var priorExtra = clamp(num(input.isaPriorExtra), 0, RULES.isaCap);

    var isaToPension = isaTo === 'pension' ? isa : 0;
    var isaToIrp = isaTo === 'irp' ? isa : 0;
    var pensionTotal = pensionIn + isaToPension;
    var irpTotal = irpIn + isaToIrp;
    var totalIn = pensionTotal + irpTotal;

    /* 연금저축 600만원 한도 → 합산 900만원 한도 */
    var pensionCounted = Math.min(pensionTotal, RULES.pensionCap);
    var pensionTrimmed = pensionTotal - pensionCounted;
    var combinedSum = pensionCounted + irpTotal;
    var baseCredited = Math.min(combinedSum, RULES.combinedCap);
    var combinedTrimmed = combinedSum - baseCredited;

    /* ISA 추가한도 — 요건 미충족이면 0 */
    var isaEligible = isa > 0 && within60 && over3;
    var isaExtraRoom = Math.max(0, RULES.isaCap - priorExtra);
    var isaExtra = isaEligible ? Math.min(pctOf(isa, RULES.isaRate), isaExtraRoom) : 0;
    var isaTrimmed = isaEligible ? Math.max(0, pctOf(isa, RULES.isaRate) - isaExtra) : 0;

    var credited = baseCredited + isaExtra;
    var uncredited = Math.max(0, totalIn - credited);

    /* 세액공제 = 소득세 + 지방소득세 */
    var incomeTax = pctOf(credited, rate.taxRate);
    var localTax = pctOf(incomeTax, RULES.localRate);
    var creditAmount = incomeTax + localTax;

    var capacity = input.taxCapacity === undefined || input.taxCapacity === null || input.taxCapacity === ''
      ? null : num(input.taxCapacity);
    var appliedCredit = capacity === null ? creditAmount : Math.min(creditAmount, capacity);
    var taxShortfall = capacity === null ? 0 : Math.max(0, creditAmount - appliedCredit);
    var taxHeadroom = capacity === null ? null : Math.max(0, capacity - appliedCredit);

    /* 일반 납입한도(연 1,800만원) — ISA 전환금액은 별도 */
    var ordinaryIn = pensionIn + irpIn;
    var overAnnualCap = ordinaryIn > RULES.contributionCap;
    var annualRoom = Math.max(0, RULES.contributionCap - ordinaryIn);

    var notes = [];
    if (pensionTrimmed > 0) {
      notes.push('연금저축은 연 600만원까지만 공제 대상입니다. 초과 납입 ' + fmtManWon(pensionTrimmed) +
        '은 세액공제되지 않지만 연금계좌에 그대로 적립됩니다(과세제외 원금).');
    }
    if (combinedTrimmed > 0) {
      notes.push('연금저축+IRP 합산 한도 900만원을 넘는 ' + fmtManWon(combinedTrimmed) +
        '은 올해 세액공제 대상이 아닙니다.');
    }
    if (isa > 0 && !over3) {
      notes.push('ISA 의무가입 3년을 채우지 못하면 전환으로 보지 않아 추가한도(10%·300만원)를 받을 수 없고, 그 전에 해지하면 받은 세제혜택이 추징됩니다.');
    }
    if (isa > 0 && !within60) {
      notes.push('ISA 추가한도는 만기일(또는 3년 경과 후 해지일)부터 60일 이내 납입분에만 적용됩니다. 60일을 넘기면 그 돈은 일반 납입으로 처리되어 추가한도가 없습니다.');
    }
    if (isaTrimmed > 0) {
      notes.push('전환금액의 10%가 300만원을 넘어 ' + fmtManWon(isaTrimmed) +
        '은 추가한도로 인정되지 않습니다. 3,000만원을 넘겨 전환해도 추가한도는 300만원입니다.');
    }
    if (priorExtra > 0) {
      notes.push('직전 과세기간에 같은 ISA 전환액으로 ' + fmtManWon(priorExtra) +
        '을 이미 적용받아 올해 추가한도는 ' + fmtManWon(isaExtraRoom) + '입니다(300만원 합산 한도).');
    }
    if (isa > 0 && isaTo === 'pension' && isa === pensionTotal && pensionTrimmed > 0) {
      notes.push('전환금액을 연금저축으로 받으면 연금저축 600만원 한도에 먼저 걸립니다. ISA 전환은 IRP로 받을 때 공제 대상이 900만원까지 늘어납니다.');
    }
    if (overAnnualCap) {
      notes.push('연금계좌 일반 납입한도는 연 1,800만원입니다. 이를 넘는 일반 납입은 실제로 처리되지 않으니 금융회사에 확인하세요.');
    }
    if (isa > 0 && within60 && over3) {
      notes.push('ISA 전환금액은 연 1,800만원 일반 납입한도와 별도로 인정됩니다(시행령 제40조의2 제2항 제1호). 다만 금융회사에 ‘ISA 만기전환금액’으로 등록해야 하며, 일반 납입으로 처리되면 1,800만원 한도에 걸립니다.');
    }
    if (taxShortfall > 0) {
      notes.push('공제 예상액 ' + fmtWon(creditAmount) + '이 공제에 쓸 수 있는 세액 ' + fmtWon(capacity) +
        '보다 커서 ' + fmtWon(taxShortfall) + '은 공제되지 않습니다. 소득세법 제61조 제3항에 따라 공제받지 못한 금액은 금융회사에 신청해 다음 과세기간 납입액으로 전환(시행령 제118조의3)할 수 있습니다.');
    }

    return {
      rate: rate,
      pensionIn: pensionIn,
      irpIn: irpIn,
      isa: isa,
      isaTo: isaTo,
      isaToLabel: isaTo === 'pension' ? '연금저축' : 'IRP',
      within60: within60,
      over3: over3,
      priorExtra: priorExtra,
      isaEligible: isaEligible,
      isaExtraRoom: isaExtraRoom,
      pensionTotal: pensionTotal,
      irpTotal: irpTotal,
      totalIn: totalIn,
      pensionCounted: pensionCounted,
      pensionTrimmed: pensionTrimmed,
      baseCredited: baseCredited,
      combinedTrimmed: combinedTrimmed,
      isaExtra: isaExtra,
      isaTrimmed: isaTrimmed,
      credited: credited,
      uncredited: uncredited,
      incomeTax: incomeTax,
      localTax: localTax,
      creditAmount: creditAmount,
      taxCapacity: capacity,
      appliedCredit: appliedCredit,
      taxShortfall: taxShortfall,
      taxHeadroom: taxHeadroom,
      ordinaryIn: ordinaryIn,
      annualRoom: annualRoom,
      overAnnualCap: overAnnualCap,
      notes: notes
    };
  }

  /** 대상액 → 세액공제액(소득세 + 지방소득세, 각각 원 미만 절사) */
  function creditFor(amount, taxRate) {
    var incomeTax = pctOf(amount, taxRate);
    return incomeTax + pctOf(incomeTax, RULES.localRate);
  }

  /* ------------------------------------------------------------------------
     ③ 12/31 추가 납입 추천
     연금저축 600만원 → IRP로 900만원 합산 한도를 채우는 순서가 유리하다.
     ------------------------------------------------------------------------ */
  function recommend(input, contrib) {
    input = input || {};
    var c = contrib || contributions(input);
    var rate = c.rate;

    var pensionRoom = Math.max(0, RULES.pensionCap - c.pensionCounted);
    var combinedRoom = Math.max(0, RULES.combinedCap - c.baseCredited);
    var wantPension = Math.min(pensionRoom, combinedRoom);
    var wantIrp = combinedRoom - wantPension;

    var allowed = Math.min(wantPension + wantIrp, c.annualRoom);
    var addPension = Math.min(wantPension, allowed);
    var addIrp = Math.min(wantIrp, Math.max(0, allowed - addPension));
    var addTotal = addPension + addIrp;

    var extraCreditFull = creditFor(addTotal, rate.taxRate);
    var limited = false;
    var usefulAmount = addTotal;
    var extraCredit = extraCreditFull;

    /* 공제에 쓸 세액이 모자라면, 그 여력 안에서 의미가 있는 납입액까지 줄인다 (1만원 단위) */
    if (c.taxHeadroom !== null && c.taxHeadroom < extraCreditFull) {
      limited = true;
      var lo = 0, hi = Math.floor(addTotal / 10000);
      while (lo < hi) {
        var mid = Math.ceil((lo + hi) / 2);
        if (creditFor(mid * 10000, rate.taxRate) <= c.taxHeadroom) lo = mid;
        else hi = mid - 1;
      }
      usefulAmount = lo * 10000;
      extraCredit = creditFor(usefulAmount, rate.taxRate);
    }

    var cappedByAnnual = addTotal < (wantPension + wantIrp);

    return {
      hasRoom: addTotal > 0,
      pension: addPension,
      irp: addIrp,
      amount: addTotal,
      usefulAmount: usefulAmount,
      combinedRoom: combinedRoom,
      annualRoom: c.annualRoom,
      cappedByAnnual: cappedByAnnual,
      extraCreditFull: extraCreditFull,
      extraCredit: extraCredit,
      limitedByTax: limited,
      remainingRoom: combinedRoom - addTotal,
      rateText: rate.rateText
    };
  }

  /* ------------------------------------------------------------------------
     ④ ISA 만기 전환 여력 (전환을 아직 안 했을 때 안내용)
     ------------------------------------------------------------------------ */
  function isaPotential(input) {
    input = input || {};
    var rate = incomeBasis(input);
    var available = num(input.isaAvailable);        // 만기 예정·보유 ISA 잔액
    var priorExtra = clamp(num(input.isaPriorExtra), 0, RULES.isaCap);
    var room = Math.max(0, RULES.isaCap - priorExtra);
    var target = Math.min(pctOf(available, RULES.isaRate), room);
    var incomeTax = pctOf(target, rate.taxRate);
    var credit = incomeTax + pctOf(incomeTax, RULES.localRate);
    return {
      available: available,
      target: target,
      credit: credit,
      room: room
    };
  }

  /* ------------------------------------------------------------------------
     종합 계산
     ------------------------------------------------------------------------ */
  function assess(input) {
    input = input || {};
    var rate = incomeBasis(input);
    var c = contributions(input);
    var rec = recommend(input, c);
    var pot = isaPotential(input);

    var notes = c.notes.slice(0);

    if (rate.useComposite && rate.mode === 'salary') {
      notes.push('근로소득 외에 합산할 소득이 있으면 총급여가 아니라 종합소득금액 4,500만원 기준으로 공제율이 갈립니다. 지금은 종합소득금액 기준으로 계산했습니다.');
    }
    if (!rate.useComposite && rate.mode === 'composite') {
      notes.push('종합소득세 신고자는 종합소득금액 4,500만원을 기준으로 16.5%/13.2%가 갈립니다.');
    }
    if (c.irpIn > 0) {
      notes.push('IRP·DC형에 회사가 넣는 사용자부담금과 이연된 퇴직소득은 세액공제 대상이 아닙니다. 본인이 추가로 넣은 금액만 입력하세요.');
    }
    if (pot.available > 0) {
      notes.push('보유 ISA ' + fmtManWon(pot.available) + '을 만기 후 60일 이내 연금계좌로 옮기면 추가 공제 대상이 ' +
        fmtManWon(pot.target) + ' 늘어 최대 ' + fmtWon(pot.credit) + '을 더 돌려받을 수 있습니다(올해 추가한도 잔여 ' +
        fmtManWon(pot.room) + ').');
    }
    notes.push('12월 31일까지 실제 입금된 금액이 2026년 귀속분입니다. 연말정산은 회사에 연금납입확인서를 내고, 종합소득세는 2027년 5월 신고 때 반영합니다.');
    notes.push('세액공제를 받은 금액과 운용수익은 나중에 연금으로 받으면 3.3~5.5%, 중도해지 등 연금 외로 받으면 기타소득세 16.5%가 붙습니다.');
    notes.push('이 계산기는 소득세·지방소득세만 봅니다. 실제 환급액은 기납부세액과 다른 공제·감면에 따라 달라집니다.');

    return {
      ok: true,
      input: input,
      rate: rate,
      contrib: c,
      recommend: rec,
      isaPotential: pot,
      notes: notes,
      rules: {
        pensionCap: RULES.pensionCap,
        combinedCap: RULES.combinedCap,
        isaCap: RULES.isaCap,
        contributionCap: RULES.contributionCap,
        effRateLow: RULES.effRateLow,
        effRateHigh: RULES.effRateHigh
      }
    };
  }

  /* ------------------------------------------------------------------------
     복사용 요약문
     ------------------------------------------------------------------------ */
  function summaryText(result, opts) {
    opts = opts || {};
    if (!result || !result.ok) return '계산 결과가 없습니다.';
    var r = result;
    var c = r.contrib;
    var rec = r.recommend;
    var L = [];

    L.push('[2026년 연금저축·IRP·ISA 세액공제 계산]');
    L.push('· 소득: ' + r.rate.filing + ' · ' + r.rate.basisLabel + ' ' + fmtManWon(r.rate.basisAmount) +
      ' → 공제율 ' + r.rate.rateText);
    L.push('· 납입: 연금저축 ' + fmtManWon(c.pensionIn) + ' + IRP ' + fmtManWon(c.irpIn) +
      (c.isa > 0 ? ' + ISA 전환 ' + fmtManWon(c.isa) + '(' + c.isaToLabel + ')' : ''));
    L.push('· 세액공제 대상: ' + fmtManWon(c.credited) +
      ' (기본 ' + fmtManWon(c.baseCredited) + (c.isaExtra > 0 ? ' + ISA 추가 ' + fmtManWon(c.isaExtra) : '') + ')');
    L.push('· 예상 세액공제(지방소득세 포함): ' + fmtWon(c.creditAmount) +
      (c.taxCapacity !== null ? ' → 적용 ' + fmtWon(c.appliedCredit) : ''));
    if (c.uncredited > 0) L.push('· 공제되지 않는 납입액: ' + fmtManWon(c.uncredited));
    if (rec.hasRoom) {
      L.push('· 12/31까지 추천: 연금저축 ' + fmtManWon(rec.pension) + ' + IRP ' + fmtManWon(rec.irp) +
        ' 추가 납입 → ' + fmtWon(rec.extraCredit) + ' 더 환급');
      if (rec.limitedByTax) L.push('   (공제에 쓸 세액이 모자라 실제 적용은 ' + fmtWon(rec.extraCredit) + '까지입니다)');
    } else {
      L.push('· 12/31까지 추가 납입해도 세액공제는 늘지 않습니다(한도 소진)');
    }
    if (r.isaPotential.available > 0) {
      L.push('· ISA ' + fmtManWon(r.isaPotential.available) + ' 만기 전환 시 최대 ' +
        fmtWon(r.isaPotential.credit) + ' 추가 절세');
    }
    if (opts.url) L.push('· 내 조건으로 다시 계산: ' + opts.url);
    L.push('※ 2026년 귀속 소득세법 제59조의3 기준 추정치입니다. 실제 환급액은 결정세액과 기납부세액에 따라 달라집니다.');
    return L.join('\n');
  }

  return {
    RULES: RULES,
    incomeBasis: incomeBasis,
    contributions: contributions,
    recommend: recommend,
    isaPotential: isaPotential,
    assess: assess,
    summaryText: summaryText,
    fmtWon: fmtWon,
    fmtMan: fmtMan,
    fmtManWon: fmtManWon,
    comma: comma,
    pctOf: pctOf
  };
});

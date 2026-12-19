const STORAGE_KEY_SETTINGS = 'showing_diary_settings';
    const STORAGE_KEY_PROPERTIES = 'showing_diary_properties';
    const STORAGE_KEY_SHOWINGS = 'showing_diary_showings';
    const STORAGE_KEY_SESSIONS = 'showing_diary_sessions';
    const STORAGE_KEY_SNAPSHOTS = 'showing_diary_snapshots';
    const MAX_FREE_PROPERTIES = 100; // 개인 무료 플랜 최대 보관 매물 한도
    const OTHER_DONG_KEY = '기타'; // 설정 지역 외 타지역 매물용 기본 구분값

    let settings = { pin: '0000', dongs: [], baseDistrict: '' };
    let properties = [];
    let showings = [];
    let showingSessions = []; // 손님별 쇼잉 세션 (날짜 + 전화번호 + 태그 매핑 + 피드백)
    let activeSessionId = null; // 현재 선택된 쇼잉 세션 (장바구니 모드)
    let isFilteringSessionOnly = false; // true: 손님에게 담긴 집만 보기, false: 전체 매물 보면서 장바구니에 담기
    let currentDongFilter = 'ALL';
    let currentSortBy = 'address'; // 기본: 깔끔한 주소순!
    let enteredPin = '';

    // 🎨 컬러 상단 고정(1팀/2팀/3팀) 테마 설정
    const PIN_TEAMS = {
      blue: {
        id: 'blue',
        name: '1팀(블루)',
        badgeText: '🔵 1팀 고정',
        bg: '#2563eb',
        textColor: '#ffffff',
        borderColor: '#1d4ed8',
        cardBg: '#eff6ff',
        lightBorder: '#93c5fd',
        lightText: '#1e40af'
      },
      green: {
        id: 'green',
        name: '2팀(그린)',
        badgeText: '🟢 2팀 고정',
        bg: '#059669',
        textColor: '#ffffff',
        borderColor: '#047857',
        cardBg: '#ecfdf5',
        lightBorder: '#a7f3d0',
        lightText: '#065f46'
      },
      orange: {
        id: 'orange',
        name: '3팀(오렌지)',
        badgeText: '🟠 3팀 고정',
        bg: '#ea580c',
        textColor: '#ffffff',
        borderColor: '#c2410c',
        cardBg: '#fff7ed',
        lightBorder: '#fed7aa',
        lightText: '#9a3412'
      }
    };
    const PIN_CYCLE = ['', 'blue', 'green', 'orange']; // 클릭 순환: 해제 -> 1팀 -> 2팀 -> 3팀 -> 해제

    function setSortBy(mode) {
      currentSortBy = mode;
      renderApp();
      checkInitialPinBanner();
    }

    window.addEventListener('DOMContentLoaded', () => {
      loadData();
      checkVaultRecoveryOnStartup();
      initDefaultDataIfEmpty();
      migrateLegacyShowingsToSessions(); // 기존 매물 아래 쇼잉 ➜ 새 손님 세션으로 100% 자동 이전
      renderApp();
      checkInitialPinBanner();
      if (sessionStorage.getItem('unlocked') === 'true') {
        document.getElementById('lockScreen').style.display = 'none';
      }
    });

    function loadData() {
      try {
        const s = localStorage.getItem(STORAGE_KEY_SETTINGS); if (s) settings = JSON.parse(s);
        const p = localStorage.getItem(STORAGE_KEY_PROPERTIES);
        if (p) {
          // Schema healing & backward compatibility
          properties = JSON.parse(p).map(item => ({
            id: item.id || 'prop-' + Date.now(),
            dong: item.dong || (settings.dongs && settings.dongs[0]) || '',
            jibun: item.jibun || '',
            ho: item.ho || '',
            building: item.building || item.buildingName || '',
            bDong: (item.bDong && item.bDong.trim() !== '') ? item.bDong.trim() : '0',
            doorPw: item.doorPw || '',
            commonPw: item.commonPw || '',
            ownerName: item.ownerName || '',
            ownerPhone: item.ownerPhone || '',
            tenantName: item.tenantName || '',
            tenantPhone: item.tenantPhone || '',
            propMemo: item.propMemo || '',
            isBuildingRep: !!item.isBuildingRep,
            isArchived: !!item.isArchived,
            officialPrice: Number(item.officialPrice) || 0,
            officialPriceDate: item.officialPriceDate || '',
            officialPriceType: item.officialPriceType || 'apart',
            lhShStatus: normalizeGuaranteeStatus(item.lhShStatus, item.lhShOk),
            hugStatus: normalizeGuaranteeStatus(item.hugStatus, item.hugOk),
            pinColor: item.pinColor || (item.isPinned || item.needsSettlement ? 'blue' : ''),
            isPinned: !!(item.pinColor || item.isPinned || item.needsSettlement),
            needsSettlement: !!(item.pinColor || item.isPinned || item.needsSettlement)
          }));
        }
        const sh = localStorage.getItem(STORAGE_KEY_SHOWINGS);
        if (sh) {
          showings = JSON.parse(sh).map(item => ({
            id: item.id || 's-' + Date.now(),
            propertyId: item.propertyId,
            date: item.date || getTodayString(),
            time: item.time || '14:00',
            clientPhone: item.clientPhone || '',
            clientName: item.clientName || '손님',
            memo: item.memo || '',
            feedback: item.feedback || '',
            status: item.status || 'pending'
          }));
        }
        const ss = localStorage.getItem(STORAGE_KEY_SESSIONS);
        if (ss) {
          showingSessions = JSON.parse(ss).map(item => ({
            id: item.id || 'sess-' + Date.now(),
            date: item.date || getTodayString(),
            time: item.time || '14:00',
            phone: item.phone || '',
            clientName: item.clientName || '',
            memo: item.memo || '',
            propertyIds: Array.isArray(item.propertyIds) ? item.propertyIds : [],
            feedbackMap: item.feedbackMap || {}, // { [propId]: feedbackText }
            status: item.status || 'active' // 'active' or 'finished'
          }));
        }

        // [자동 정리 마이그레이션] 사용자가 직접 입력하지 않고 구버전 기본 샘플(성산동/중동)만 남아있는 경우 초기화
        cleanLegacyDefaultSampleData();
      } catch(e){}
    }

    function cleanLegacyDefaultSampleData() {
      // 1. 매물이 오직 구버전 기본 샘플(prop-1, prop-2 또는 성산동 234-12, 중동 65-4)만 있는 경우
      const isOnlySampleProperties = properties.length > 0 && properties.every(p => 
        (p.id === 'prop-1' || p.id === 'prop-2') ||
        (p.dong === '성산동' && p.jibun === '234-12' && p.building === '성산아트빌') ||
        (p.dong === '중동' && p.jibun === '65-4' && p.building === '대우베스트')
      );

      // 매물이 아예 없거나, 오직 기본 샘플만 있는 상태일 때
      if (properties.length === 0 || isOnlySampleProperties) {
        // 동네 설정이 구버전 기본값(['성산동', '중동'])으로만 되어 있는 경우
        const hasOnlyDefaultDongs = Array.isArray(settings.dongs) && 
          settings.dongs.length > 0 && 
          settings.dongs.every(d => d === '성산동' || d === '중동');

        if (isOnlySampleProperties) {
          properties = [];
          showings = [];
          showingSessions = [];
        }

        if (hasOnlyDefaultDongs) {
          settings.dongs = [];
          if (settings.baseDistrict === '서울특별시 마포구') {
            settings.baseDistrict = '';
          }
        }

        // 변경사항이 발생했으면 저장하여 브라우저 로컬스토리지 잔존 데이터 완전 정리
        if (isOnlySampleProperties || hasOnlyDefaultDongs) {
          saveData(false);
        }
      }
    }

    /* 전화번호 포맷 헬퍼 */
    function formatPhone(raw) {
      if (!raw) return '';
      const clean = String(raw).replace(/[^0-9]/g, '');
      if (clean.length === 11) {
        return clean.replace(/^(\d{3})(\d{4})(\d{4})$/, '$1-$2-$3');
      } else if (clean.length === 10) {
        if (clean.startsWith('02')) {
          return clean.replace(/^(\d{2})(\d{4})(\d{4})$/, '$1-$2-$3');
        } else {
          return clean.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
        }
      } else if (clean.length === 9 && clean.startsWith('02')) {
        return clean.replace(/^(\d{2})(\d{3})(\d{4})$/, '$1-$2-$3');
      } else if (clean.length === 4) {
        return clean; // 뒷 4자리만 입력한 경우
      }
      return raw.trim();
    }

    /* 기존 매물에 붙어있던 구버전 showings ➜ 새로운 손님 세션으로 100% 안전 자동 이전 */
    function migrateLegacyShowingsToSessions() {
      try {
        if (!showings || showings.length === 0) return;
        let hasMigrated = false;

        showings.forEach(s => {
          const rawPhone = s.clientPhone || '';
          const phone = rawPhone ? formatPhone(rawPhone) : (s.clientName || '손님');
          
          // 이미 동일 손님/날짜 세션이 있는지 확인
          let existingSession = showingSessions.find(sess => 
            (sess.phone === phone || (rawPhone && sess.phone.includes(rawPhone.slice(-4)))) &&
            sess.date === s.date
          );

          if (!existingSession) {
            existingSession = {
              id: 'sess-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
              date: s.date || getTodayString(),
              time: s.time || '14:00',
              phone: phone,
              clientName: s.clientName || '손님',
              memo: s.memo || '',
              propertyIds: [],
              feedbackMap: {},
              status: 'active'
            };
            showingSessions.push(existingSession);
            hasMigrated = true;
          }

          if (s.propertyId && !existingSession.propertyIds.includes(s.propertyId)) {
            existingSession.propertyIds.push(s.propertyId);
            hasMigrated = true;
          }

          if (s.feedback && s.propertyId) {
            if (!existingSession.feedbackMap) existingSession.feedbackMap = {};
            if (!existingSession.feedbackMap[s.propertyId]) {
              existingSession.feedbackMap[s.propertyId] = s.feedback;
              hasMigrated = true;
            }
          }
        });

        if (hasMigrated) {
          saveData(false);
        }
      } catch(err) {
        console.error('Migration error:', err);
      }
    }

    function pushSnapshot() {
      try {
        const snaps = JSON.parse(localStorage.getItem(STORAGE_KEY_SNAPSHOTS) || '[]');
        snaps.unshift({
          timestamp: new Date().toISOString(),
          properties: properties,
          showings: showings,
          showingSessions: showingSessions
        });
        if (snaps.length > 5) snaps.length = 5;
        localStorage.setItem(STORAGE_KEY_SNAPSHOTS, JSON.stringify(snaps));
      } catch(e){}
    }

    function restoreLatestSnapshot() {
      try {
        const snaps = JSON.parse(localStorage.getItem(STORAGE_KEY_SNAPSHOTS) || '[]');
        if (snaps.length < 2) {
          alert('되돌릴 수 있는 이전 저장 기록이 아직 없습니다.');
          return;
        }
        if (!confirm('직전 저장 상태로 데이터를 되돌리시겠습니까?')) return;
        const target = snaps[1]; // previous state
        properties = target.properties || [];
        showings = target.showings || [];
        showingSessions = target.showingSessions || [];
        saveData(false);
        renderApp();
        closeModal('settingsModal');
        showToast('🔄 직전 저장 상태로 복구되었습니다!');
      } catch(e){ alert('복구 중 오류가 발생했습니다.'); }
    }

    function saveData(createSnapshot = true) {
      if (createSnapshot) pushSnapshot();
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
      localStorage.setItem(STORAGE_KEY_PROPERTIES, JSON.stringify(properties));
      localStorage.setItem(STORAGE_KEY_SHOWINGS, JSON.stringify(showings));
      localStorage.setItem(STORAGE_KEY_SESSIONS, JSON.stringify(showingSessions));
      syncVaultToNative();
    }

    /* --- AES-256 Web Crypto Vault Engine (앱 삭제 대비 영구 보존) --- */
    async function deriveVaultKey(pin, salt) {
      const enc = new TextEncoder();
      const keyMaterial = await crypto.subtle.importKey(
        "raw", enc.encode(pin), { name: "PBKDF2" }, false, ["deriveKey"]
      );
      return crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
        keyMaterial,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
      );
    }

    function u8ToBase64(u8) {
      let s = '';
      for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
      return btoa(s);
    }

    function base64ToU8(b64) {
      const s = atob(b64);
      const u8 = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
      return u8;
    }

    async function encryptVault(dataObj, pin) {
      const enc = new TextEncoder();
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await deriveVaultKey(pin, salt);
      const cipher = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        enc.encode(JSON.stringify(dataObj))
      );
      return JSON.stringify({
        type: "showing_note_encrypted_vault",
        v: "1.2.0",
        salt: u8ToBase64(salt),
        iv: u8ToBase64(iv),
        data: u8ToBase64(new Uint8Array(cipher)),
        savedAt: new Date().toISOString()
      });
    }

    async function decryptVault(bundleStr, pin) {
      const bundle = typeof bundleStr === 'string' ? JSON.parse(bundleStr) : bundleStr;
      if (bundle.type !== "showing_note_encrypted_vault") {
        throw new Error("올바른 암호화 금고 파일 형식이 아닙니다.");
      }
      const salt = base64ToU8(bundle.salt);
      const iv = base64ToU8(bundle.iv);
      const cipher = base64ToU8(bundle.data);
      const key = await deriveVaultKey(pin, salt);
      const decBuf = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        key,
        cipher
      );
      const dec = new TextDecoder();
      return JSON.parse(dec.decode(decBuf));
    }

    async function syncVaultToNative() {
      try {
        const payload = { settings, properties, showings, showingSessions, time: new Date().toISOString() };
        const encStr = await encryptVault(payload, settings.pin);
        localStorage.setItem('showing_note_encrypted_vault', encStr);
        if (window.AndroidBridge && window.AndroidBridge.saveEncryptedVault) {
          window.AndroidBridge.saveEncryptedVault(encStr);
        }
      } catch(e){}
    }

    async function exportEncryptedVaultFile() {
      try {
        const payload = { settings, properties, showings, showingSessions };
        const encStr = await encryptVault(payload, settings.pin);
        const blob = new Blob([encStr], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `중개사_쇼잉수첩_보안금고_${getTodayString()}.enc`;
        a.click();
        showToast('🔐 암호화 금고 파일이 안전하게 다운로드되었습니다');
      } catch(e) { alert('암호화 중 오류가 발생했습니다.'); }
    }

    function importEncryptedVaultFile(e) {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (evt) => {
        try {
          const pin = prompt('이 암호화 금고를 생성할 때 사용한 비밀번호(PIN)를 입력하세요:');
          if (!pin) return;
          const restored = await decryptVault(evt.target.result, pin);
          if (restored.properties) {
            settings = restored.settings || settings;
            properties = restored.properties || [];
            showings = restored.showings || [];
            showingSessions = restored.showingSessions || [];
            saveData(false);
            renderApp();
            showToast('🎉 암호화 금고에서 데이터가 100% 복원되었습니다!');
          }
        } catch(err) {
          alert('비밀번호가 맞지 않거나 손상된 파일입니다.');
        }
      };
      reader.readAsText(file);
    }

    async function checkVaultRecoveryOnStartup() {
      if (properties.length === 0) {
        let vaultStr = '';
        if (window.AndroidBridge && window.AndroidBridge.hasEncryptedVault && window.AndroidBridge.hasEncryptedVault()) {
          vaultStr = window.AndroidBridge.loadEncryptedVault();
        } else {
          vaultStr = localStorage.getItem('showing_note_encrypted_vault') || '';
        }

        if (vaultStr) {
          window._pendingVaultStr = vaultStr;
          setTimeout(() => openModal('vaultRecoveryModal'), 400);
        }
      }
    }

    async function submitVaultRecovery() {
      const pin = document.getElementById('vaultRecoveryPinInput').value.trim();
      if (!pin) return alert('비밀번호를 입력하세요.');
      try {
        const restored = await decryptVault(window._pendingVaultStr, pin);
        if (restored.properties) {
          settings = restored.settings || settings;
          properties = restored.properties || [];
          showings = restored.showings || [];
          showingSessions = restored.showingSessions || [];
          saveData(false);
          closeModal('vaultRecoveryModal');
          renderApp();
          showToast('🎉 이전 장부 데이터가 100% 복원되었습니다!');
        }
      } catch(err) {
        alert('비밀번호가 일치하지 않습니다.');
      }
    }

    function initDefaultDataIfEmpty() {
      // 신규 사용자를 위해 기본 샘플 매물은 생성하지 않고 비워둡니다.
      if (false && properties.length === 0) {
        properties = [
          {
            id: 'prop-1',
            dong: '성산동',
            jibun: '234-12',
            ho: '201호',
            building: '성산아트빌',
            doorPw: '1357*',
            commonPw: '#1234*',
            ownerName: '임대인',
            ownerPhone: '010-3456-7890'
          },
          {
            id: 'prop-2',
            dong: '중동',
            jibun: '65-4',
            ho: '302호',
            building: '대우베스트',
            doorPw: '0089#',
            commonPw: '종0101',
            ownerName: '관리소장',
            ownerPhone: '010-9876-1234'
          }
        ];
        const today = getTodayString();
        showings = [
          {
            id: 's-1',
            propertyId: 'prop-1',
            date: today,
            time: '14:00',
            clientName: '직방 (5678)',
            clientPhone: '010-1234-5678',
            memo: '전세 2억3천선, 주차 확인 희망',
            feedback: ''
          },
          {
            id: 's-2',
            propertyId: 'prop-1',
            date: '2026-10-18',
            time: '11:00',
            clientName: 'LH/버팀목 (3321)',
            clientPhone: '010-5555-3321',
            memo: '',
            feedback: '채광 좋다고 마음에 들어함. 대출 한도 조회 후 재연락 주기로 함'
          },
          {
            id: 's-3',
            propertyId: 'prop-2',
            date: today,
            time: '16:30',
            clientName: '신혼부부 (8899)',
            clientPhone: '010-7777-8899',
            memo: '즉시입주 가능여부 체크',
            feedback: ''
          }
        ];
        saveData();
      }
    }

    /* RENDER CORE: ADDRESS FIRST, INDENTED SHOWINGS */
    
    function escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;')
        .replace(/\n/g, '<br>');
    }

    function escapeJsStr(str) {
      if (!str) return '';
      return String(str)
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/"/g, '&quot;')
        .replace(/\r?\n/g, ' ');
    }

    function getConfiguredDongs() {
      return (Array.isArray(settings.dongs) ? settings.dongs : []).filter(d => d && d !== OTHER_DONG_KEY);
    }

    function buildNaverMapUrl(dong, jibun) {
      const cleanDong = (dong || '').trim();
      const cleanJibun = (jibun || '').trim();
      let fullAddr = '';
      if (cleanDong === OTHER_DONG_KEY) {
        // 기타(타지역): 기본 시/구 및 '기타' 문구를 붙이지 않고 입력한 전체 주소 그대로 네이버 지도 검색
        fullAddr = cleanJibun;
      } else {
        fullAddr = [settings.baseDistrict || '', cleanDong, cleanJibun]
          .map(s => s.trim())
          .filter(Boolean)
          .join(' ');
      }
      return `https://m.map.naver.com/search2/search.naver?query=${encodeURIComponent(fullAddr)}`;
    }

    function updateAddressFieldForDong(dong) {
      const labelEl = document.getElementById('formJibunLabel');
      const inputEl = document.getElementById('formJibun');
      const hintEl = document.getElementById('otherRegionHint');
      const isOther = (dong === OTHER_DONG_KEY);

      if (labelEl) {
        labelEl.innerHTML = isOther
          ? '타지역 전체 주소 (시/구/동 + 번지 또는 도로명) <span style="color:red">*</span>'
          : '지번 <span style="color:red">*</span>';
      }
      if (inputEl) {
        inputEl.placeholder = isOther
          ? '예: 서대문구 연희동 123-4 또는 강남구 테헤란로 152'
          : '예: 234-12 (번지수)';
      }
      if (hintEl) {
        hintEl.style.display = isOther ? 'block' : 'none';
      }
    }

    function buildFullAddressText(dong, jibun, bDong, ho) {
      const cleanDong = (dong || '').trim();
      const cleanJibun = (jibun || '').trim();
      const cleanBDong = (bDong && bDong !== '0') ? String(bDong).trim() : '';
      const cleanHo = (ho || '').trim();
      const base = cleanDong === OTHER_DONG_KEY
        ? [cleanJibun]
        : [settings.baseDistrict || '', cleanDong, cleanJibun];
      return [...base, cleanBDong, cleanHo]
        .map(s => String(s || '').trim())
        .filter(Boolean)
        .join(' ');
    }

    function calcOfficialPrice126(manwon) {
      const n = Number(manwon);
      if (!Number.isFinite(n) || n <= 0) return 0;
      return Math.floor((Math.round(n) * 126) / 100);
    }

    function formatKoreanPrice(manwon) {
      const n = Math.round(Number(manwon) || 0);
      if (n <= 0) return '';
      const eok = Math.floor(n / 10000);
      const rest = n % 10000;
      if (eok > 0 && rest > 0) {
        return `${eok}억 ${rest.toLocaleString('ko-KR')}만`;
      }
      if (eok > 0) {
        return `${eok}억`;
      }
      return `${rest.toLocaleString('ko-KR')}만`;
    }

    const GUARANTEE_STATUS_CYCLE = ['unknown', 'possible', 'impossible'];
    const GUARANTEE_STATUS_META = {
      unknown: { label: '미확인', icon: '⬜' },
      possible: { label: '가능', icon: '✅' },
      impossible: { label: '불가', icon: '❌' }
    };

    function normalizeGuaranteeStatus(statusVal, legacyBool) {
      if (statusVal === 'unknown' || statusVal === 'possible' || statusVal === 'impossible') {
        return statusVal;
      }
      return legacyBool ? 'possible' : 'unknown';
    }

    function setFormGuaranteeStatus(kind, statusVal) {
      const safeVal = normalizeGuaranteeStatus(statusVal, false);
      const inputId = kind === 'lhSh' ? 'formLhShStatus' : 'formHugStatus';
      const groupId = kind === 'lhSh' ? 'segLhShGroup' : 'segHugGroup';
      const hiddenInput = document.getElementById(inputId);
      const group = document.getElementById(groupId);
      if (hiddenInput) hiddenInput.value = safeVal;
      if (group) {
        group.querySelectorAll('.guarantee-seg-btn').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.val === safeVal);
        });
      }
    }

    function getOfficialPriceCycleInfo(savedDateStr) {
      const now = new Date();
      const y = now.getFullYear();
      const m = now.getMonth() + 1;
      const d = now.getDate();
      // 공동주택 공시가격은 매년 4월 30일 전후 확정 공시 (1년 1회)
      const cycleYear = (m > 4 || (m === 4 && d >= 30)) ? y : (y - 1);
      const cycleStart = `${cycleYear}-04-30`;
      const hasDate = !!(savedDateStr && /^\d{4}-\d{2}-\d{2}$/.test(savedDateStr));
      const needsUpdate = hasDate ? (savedDateStr < cycleStart) : true;
      const shortDate = hasDate ? `${savedDateStr.slice(2, 4)}.${savedDateStr.slice(5, 7)}.${savedDateStr.slice(8, 10)}` : '';
      return { cycleYear, cycleStart, hasDate, needsUpdate, shortDate };
    }

    function updateOfficialPricePreview() {
      const input = document.getElementById('formOfficialPrice');
      const preview = document.getElementById('officialPricePreview');
      if (!input || !preview) return;
      const raw = Number(String(input.value || '').replace(/[^0-9]/g, ''));
      if (!raw || raw <= 0) {
        preview.innerHTML = `<span style="color:#64748b;">공시가를 입력하면 <b>126% 한도</b>가 자동 계산됩니다.</span>`;
        return;
      }
      if (raw >= 10000000) {
        preview.innerHTML = `<span style="color:#b45309; font-weight:700;">💡 만원 단위로 입력해 주세요 (예: 1억 5천만원 ➜ <b>15000</b>)</span>`;
        return;
      }
      const p126 = calcOfficialPrice126(raw);
      const savedDate = input.dataset.savedDate || '';
      const origPrice = Number(input.dataset.origPrice || 0);
      const priceType = input.dataset.priceType || 'apart';
      const dateStrToCheck = (raw === origPrice && savedDate) ? savedDate : getTodayString();
      const cycle = getOfficialPriceCycleInfo(dateStrToCheck);
      const typeLabel = priceType === 'indvd' ? '🏠 개별주택(건물전체)' : '공시가';
      const dateBadge = cycle.needsUpdate
        ? `<span class="price-date-badge is-stale">🔄 ${cycle.cycleYear} 갱신필요 (${cycle.shortDate})</span>`
        : `<span class="price-date-badge">📅 ${cycle.shortDate} 확인</span>`;
      preview.innerHTML = `
        <span class="guarantee-calc-item">
          <span class="label">${typeLabel}</span>
          <span class="val">${formatKoreanPrice(raw)}</span>
        </span>
        <span class="guarantee-calc-item is-126">
          <span class="label">126% 한도</span>
          <span class="val">${formatKoreanPrice(p126)}</span>
        </span>
        ${dateBadge}
      `;
    }

    /* --- 브이월드(V-World) 공동주택 공시가격 JSONP 자동조회 엔진 --- */
    const DEFAULT_VWORLD_KEY = '80194C85-0EE3-3220-A3C1-3268AD8756B9';
    const DEFAULT_VWORLD_DOMAIN = 'http://localhost';
    let __vworldJsonpSeq = 0;
    let __lastFetchedPriceUnits = [];
    let __pricePickerTargetPropId = '';

    function getVworldConfig() {
      return {
        key: (settings && settings.vworldKey) ? String(settings.vworldKey).trim() : DEFAULT_VWORLD_KEY,
        domain: (settings && settings.vworldDomain) ? String(settings.vworldDomain).trim() : DEFAULT_VWORLD_DOMAIN
      };
    }

    function vworldJsonpRequest(baseUrl, timeoutMs = 9500) {
      return new Promise((resolve, reject) => {
        const cbName = `__vwCb_${Date.now()}_${++__vworldJsonpSeq}`;
        const sep = baseUrl.includes('?') ? '&' : '?';
        const script = document.createElement('script');
        let finished = false;

        const cleanup = () => {
          if (script.parentNode) script.parentNode.removeChild(script);
          try { delete window[cbName]; } catch { window[cbName] = undefined; }
        };

        const timer = setTimeout(() => {
          if (finished) return;
          finished = true;
          cleanup();
          reject(new Error('조회 시간이 초과되었습니다.'));
        }, timeoutMs);

        window[cbName] = (data) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          cleanup();
          resolve(data);
        };

        script.onerror = () => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          cleanup();
          reject(new Error('네트워크 연결 또는 브이월드 응답 오류'));
        };

        script.src = `${baseUrl}${sep}callback=${cbName}`;
        document.head.appendChild(script);
      });
    }

    function normalizeMatchDong(str) {
      const s = String(str || '').trim().toLowerCase().replace(/\s+/g, '').replace(/동$/, '');
      return s === '0' ? '' : s;
    }

    function normalizeMatchHo(str) {
      let s = String(str || '').trim().toLowerCase().replace(/\s+/g, '');
      s = s.replace(/호$/, '');
      s = s.replace(/^(지하|지층|지|b-?)/, 'b');
      return s;
    }

    function buildPnuFromStructure(structure, fallbackJibun) {
      if (!structure) return '';
      const code10 = String(structure.level4LC || '').replace(/[^0-9]/g, '');
      if (code10.length !== 10) return '';
      const rawJibun = String(structure.level5 || fallbackJibun || '').trim();
      const m = rawJibun.match(/(산\s*)?(\d{1,4})(?:\s*-\s*(\d{1,4}))?/);
      if (!m) return '';
      const isSan = m[1] ? '2' : '1';
      const bon = String(parseInt(m[2], 10)).padStart(4, '0');
      const bu = String(parseInt(m[3] || '0', 10)).padStart(4, '0');
      return `${code10}${isSan}${bon}${bu}`;
    }

    async function resolveAddressViaVworldJsonp(queryAddr, fallbackJibun, cfg) {
      for (const addrType of ['PARCEL', 'ROAD']) {
        const url =
          `https://api.vworld.kr/req/address?service=address&request=getcoord&version=2.0` +
          `&crs=epsg:4326&format=json&refine=true&simple=false&type=${addrType}` +
          `&address=${encodeURIComponent(queryAddr)}` +
          `&key=${encodeURIComponent(cfg.key)}` +
          `&domain=${encodeURIComponent(cfg.domain)}`;
        try {
          const data = await vworldJsonpRequest(url);
          if (data?.response?.status === 'OK' && data?.response?.result?.point) {
            const point = data.response.result.point;
            const structure = data.response?.refined?.structure || null;
            const pnu = addrType === 'PARCEL' ? buildPnuFromStructure(structure, fallbackJibun) : '';
            return { point, pnu, addrType };
          }
        } catch (e) {}
      }
      for (const cat of ['parcel', 'road']) {
        const url =
          `https://api.vworld.kr/req/search?service=search&request=search&version=2.0` +
          `&crs=EPSG:4326&size=5&page=1&type=address&category=${cat}&format=json` +
          `&query=${encodeURIComponent(queryAddr)}` +
          `&key=${encodeURIComponent(cfg.key)}` +
          `&domain=${encodeURIComponent(cfg.domain)}`;
        try {
          const data = await vworldJsonpRequest(url);
          const items = data?.response?.result?.items || [];
          if (items.length > 0 && items[0].point) {
            const rawId = String(items[0].id || '');
            const pnu = /^\d{19}$/.test(rawId) ? rawId : '';
            return { point: items[0].point, pnu, addrType: cat.toUpperCase() };
          }
        } catch (e) {}
      }
      return null;
    }

    async function lookupOfficialPricesByAddress({ district, dong, jibun, bDong, ho }) {
      const cfg = getVworldConfig();
      const cleanDong = (dong || '').trim();
      const cleanJibun = (jibun || '').trim();
      if (!cleanJibun) {
        return { ok: false, error: '지번(또는 주소)을 먼저 입력해 주세요.' };
      }

      const queryAddr = cleanDong === OTHER_DONG_KEY
        ? cleanJibun
        : [district || '', cleanDong, cleanJibun].map(s => String(s).trim()).filter(Boolean).join(' ');

      if (!district && cleanDong !== OTHER_DONG_KEY && !/[시구군]/.test(queryAddr)) {
        return { ok: false, error: '⚙️ 설정에서 [기본 시/구]를 먼저 입력해 주세요. (예: 서울특별시 영등포구)' };
      }

      const geo = await resolveAddressViaVworldJsonp(queryAddr, cleanJibun, cfg);
      if (!geo || !geo.point || !geo.point.x || !geo.point.y) {
        return { ok: false, error: `주소("${queryAddr}")의 좌표를 찾지 못했습니다. 지번과 시/구를 확인해 주세요.` };
      }

      const pt = geo.point;
      let pnu = geo.pnu || '';

      // 2순위: 좌표 -> 역지오코딩(getAddress, type=PARCEL)으로 10자리 법정동코드 + 지번 획득
      if (!/^\d{19}$/.test(pnu)) {
        const revUrl =
          `https://api.vworld.kr/req/address?service=address&request=getAddress&version=2.0` +
          `&crs=epsg:4326&point=${encodeURIComponent(`${pt.x},${pt.y}`)}` +
          `&format=json&type=PARCEL&zipcode=false&simple=false` +
          `&key=${encodeURIComponent(cfg.key)}` +
          `&domain=${encodeURIComponent(cfg.domain)}`;
        try {
          const revData = await vworldJsonpRequest(revUrl);
          const revArr = Array.isArray(revData?.response?.result) ? revData.response.result : [];
          for (const item of revArr) {
            const candidate = buildPnuFromStructure(item?.structure, cleanJibun);
            if (/^\d{19}$/.test(candidate)) {
              pnu = candidate;
              break;
            }
          }
        } catch (e) {}
      }

      // 3순위: 연속지적도(LP_PA_CBND_BUBUN) 보조 조회
      if (!/^\d{19}$/.test(pnu)) {
        const pnuUrl =
          `https://api.vworld.kr/req/data?service=data&request=GetFeature` +
          `&data=LP_PA_CBND_BUBUN&geometry=false&format=json&crs=EPSG:4326` +
          `&geomFilter=${encodeURIComponent(`POINT(${pt.x} ${pt.y})`)}` +
          `&key=${encodeURIComponent(cfg.key)}` +
          `&domain=${encodeURIComponent(cfg.domain)}`;
        try {
          const pnuData = await vworldJsonpRequest(pnuUrl);
          const features = pnuData?.response?.result?.featureCollection?.features || [];
          pnu = String(features[0]?.properties?.pnu || '');
        } catch (e) {}
      }

      if (!/^\d{19}$/.test(pnu)) {
        return { ok: false, error: `주소("${queryAddr}")의 필지코드(PNU)를 찾지 못했습니다. 지번을 확인해 주세요.` };
      }

      // 1차 조회: 공동주택 공시가격 (아파트 · 연립 · 다세대)
      const curYear = new Date().getFullYear();
      const years = [curYear, curYear - 1, curYear - 2];
      let rawFields = [];
      let foundYear = '';
      let priceType = 'apart';

      for (const yr of years) {
        const priceUrl =
          `https://api.vworld.kr/ned/data/getApartHousingPriceAttr` +
          `?key=${encodeURIComponent(cfg.key)}` +
          `&domain=${encodeURIComponent(cfg.domain)}` +
          `&pnu=${encodeURIComponent(pnu)}` +
          `&stdrYear=${yr}&format=json&numOfRows=1000&pageNo=1`;
        try {
          const data = await vworldJsonpRequest(priceUrl);
          const f = data?.apartHousingPrices?.field || data?.response?.field;
          const arr = Array.isArray(f) ? f : (f ? [f] : []);
          if (arr.length > 0) {
            rawFields = arr;
            foundYear = String(yr);
            priceType = 'apart';
            break;
          }
        } catch (e) {}
      }

      // 2차 자동 폴백: 개별주택 공시가격 (단독 · 다가구주택 — 건물 전체 기준)
      if (rawFields.length === 0) {
        for (const yr of years) {
          const indvdUrl =
            `https://api.vworld.kr/ned/data/getIndvdHousingPriceAttr` +
            `?key=${encodeURIComponent(cfg.key)}` +
            `&domain=${encodeURIComponent(cfg.domain)}` +
            `&pnu=${encodeURIComponent(pnu)}` +
            `&stdrYear=${yr}&format=json&numOfRows=50&pageNo=1`;
          try {
            const data = await vworldJsonpRequest(indvdUrl);
            const f = data?.indvdHousingPrices?.field || data?.indvdHousingPrice?.field || data?.response?.field;
            const arr = Array.isArray(f) ? f : (f ? [f] : []);
            const validArr = arr.filter(item => Number(String(item.housePc || item.pblntfPc || '0').replace(/[^0-9]/g, '')) > 0);
            if (validArr.length > 0) {
              rawFields = validArr;
              foundYear = String(yr);
              priceType = 'indvd';
              break;
            }
          } catch (e) {}
        }
      }

      if (rawFields.length === 0) {
        return {
          ok: false,
          error: '공시가격이 등록되지 않은 건물입니다. (근린생활·오피스텔·신축 미공시 등)'
        };
      }

      if (priceType === 'indvd') {
        const indvdUnits = rawFields
          .map((f, idx) => {
            const won = Number(String(f.housePc || f.pblntfPc || '0').replace(/[^0-9]/g, ''));
            const priceManwon = Math.round(won / 10000);
            const dongCode = String(f.dongCode || '').trim();
            return {
              building: '',
              typeName: '단독/다가구 (건물전체)',
              priceType: 'indvd',
              dongNm: (dongCode && dongCode !== '0' && dongCode !== '00') ? dongCode : '',
              floorNm: '',
              hoNm: rawFields.length > 1 ? `동 ${dongCode || (idx + 1)}` : '건물 전체',
              area: f.calcPlotAr || f.buldCalcTotAr || '',
              priceManwon,
              price126Manwon: calcOfficialPrice126(priceManwon),
              stdrYear: f.stdrYear || foundYear
            };
          })
          .filter(u => u.priceManwon > 0);

        return {
          ok: true,
          priceType: 'indvd',
          stdrYear: foundYear,
          pnu,
          matched: indvdUnits.length === 1 ? indvdUnits[0] : null,
          units: indvdUnits
        };
      }

      const units = rawFields
        .map(f => {
          const won = Number(String(f.pblntfPc || '0').replace(/[^0-9]/g, ''));
          const priceManwon = Math.round(won / 10000);
          return {
            building: f.aphusNm || '',
            typeName: f.aphusSeCodeNm || '공동주택',
            priceType: 'apart',
            dongNm: f.dongNm || '',
            floorNm: f.floorNm || '',
            hoNm: f.hoNm || '',
            area: f.prvuseAr || '',
            priceManwon,
            price126Manwon: calcOfficialPrice126(priceManwon),
            stdrYear: f.stdrYear || foundYear
          };
        })
        .filter(u => u.priceManwon > 0)
        .sort((a, b) => {
          const dCmp = (a.dongNm || '').localeCompare(b.dongNm || '', undefined, { numeric: true });
          if (dCmp !== 0) return dCmp;
          return (a.hoNm || '').localeCompare(b.hoNm || '', undefined, { numeric: true });
        });

      const targetDong = normalizeMatchDong(bDong);
      const targetHo = normalizeMatchHo(ho);
      let matched = null;

      if (targetHo) {
        matched =
          units.find(u => normalizeMatchHo(u.hoNm) === targetHo && (!targetDong || normalizeMatchDong(u.dongNm) === targetDong)) ||
          units.find(u => normalizeMatchHo(u.hoNm) === targetHo) ||
          null;
      } else if (units.length === 1) {
        matched = units[0];
      }

      return { ok: true, priceType: 'apart', stdrYear: foundYear, pnu, matched, units };
    }

    function formatUnitPickerLabel(u) {
      if (u.priceType === 'indvd') {
        return `🏠 ${u.hoNm || '건물 전체'}`;
      }
      const dongPart = (u.dongNm && u.dongNm !== '0') ? `${u.dongNm}동 ` : '';
      const hoPart = u.hoNm ? (u.hoNm.endsWith('호') ? u.hoNm : `${u.hoNm}호`) : '호수미상';
      return `${dongPart}${hoPart}`.trim();
    }

    function applyPickedPriceInModal(idx) {
      const u = __lastFetchedPriceUnits[idx];
      if (!u) return;
      const priceInput = document.getElementById('formOfficialPrice');
      if (priceInput) {
        priceInput.value = String(u.priceManwon);
        priceInput.dataset.savedDate = getTodayString();
        priceInput.dataset.origPrice = String(u.priceManwon);
        priceInput.dataset.priceType = u.priceType || 'apart';
        priceInput.dataset.autoVerified = 'true';
      }
      const hoInput = document.getElementById('formHo');
      if (hoInput && !hoInput.value.trim() && u.hoNm && u.priceType !== 'indvd') {
        hoInput.value = u.hoNm.endsWith('호') ? u.hoNm : `${u.hoNm}호`;
      }
      const bldgInput = document.getElementById('formBuilding');
      if (bldgInput && !bldgInput.value.trim() && u.building) {
        bldgInput.value = u.building;
      }
      const picker = document.getElementById('modalPriceUnitPicker');
      if (picker) picker.style.display = 'none';
      updateOfficialPricePreview();
      showToast(`🏛️ ${formatUnitPickerLabel(u)} 공시가 ${formatKoreanPrice(u.priceManwon)} 적용 완료!`);
    }

    async function autoFetchOfficialPriceInModal() {
      const btn = document.getElementById('btnAutoFetchPrice');
      const picker = document.getElementById('modalPriceUnitPicker');
      const dong = (document.getElementById('formDong')?.value || '').trim();
      const jibun = (document.getElementById('formJibun')?.value || '').trim();
      const bDong = (document.getElementById('formBDong')?.value || '').trim();
      const ho = (document.getElementById('formHo')?.value || '').trim();

      if (!jibun) {
        showToast('먼저 지번을 입력해 주세요.');
        document.getElementById('formJibun')?.focus();
        return;
      }

      if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ 조회중...';
      }
      if (picker) picker.style.display = 'none';

      try {
        const res = await lookupOfficialPricesByAddress({
          district: settings.baseDistrict || '',
          dong, jibun, bDong, ho
        });

        if (!res.ok) {
          showToast(`⚠️ ${res.error}`);
          const preview = document.getElementById('officialPricePreview');
          if (preview) {
            preview.innerHTML = `<span style="color:#b45309; font-weight:700;">⚠️ ${escapeHtml(res.error)}</span>`;
          }
          return;
        }

        __lastFetchedPriceUnits = res.units;

        if (res.matched) {
          const m = res.matched;
          const priceInput = document.getElementById('formOfficialPrice');
          if (priceInput) {
            priceInput.value = String(m.priceManwon);
            priceInput.dataset.savedDate = getTodayString();
            priceInput.dataset.origPrice = String(m.priceManwon);
            priceInput.dataset.priceType = m.priceType || res.priceType || 'apart';
            priceInput.dataset.autoVerified = 'true';
          }
          const bldgInput = document.getElementById('formBuilding');
          if (bldgInput && !bldgInput.value.trim() && m.building) {
            bldgInput.value = m.building;
          }
          updateOfficialPricePreview();
          const kindPrefix = (m.priceType === 'indvd') ? '🏠 단독/다가구(전체) ' : '🏛️ ';
          showToast(`${kindPrefix}${m.stdrYear}년 공시가 ${formatKoreanPrice(m.priceManwon)} · 126% ${formatKoreanPrice(m.price126Manwon)}`);
        } else if (picker) {
          picker.innerHTML = `
            <div class="price-unit-picker-header">
              <span>🏢 ${escapeHtml(res.units[0]?.building || '건물')} (${res.stdrYear}년 · ${res.units.length}세대) — 호수를 선택하세요</span>
              <span style="cursor:pointer; color:#64748b;" onclick="document.getElementById('modalPriceUnitPicker').style.display='none'">✕</span>
            </div>
            <div class="price-unit-picker-list">
              ${res.units.slice(0, 80).map((u, idx) => `
                <button type="button" class="price-unit-option-btn" onclick="applyPickedPriceInModal(${idx})">
                  <span class="price-unit-option-left">
                    ${escapeHtml(formatUnitPickerLabel(u))}
                    <small>${escapeHtml(u.typeName)}${u.area ? ` · 전용 ${u.area}㎡` : ''}</small>
                  </span>
                  <span class="price-unit-option-right">
                    <span class="p-main">공시 ${formatKoreanPrice(u.priceManwon)}</span>
                    <span class="p-126">126% ${formatKoreanPrice(u.price126Manwon)}</span>
                  </span>
                </button>
              `).join('')}
            </div>
          `;
          picker.style.display = 'block';
          showToast(`🏢 ${res.units.length}개 세대 조회됨 — 해당 호수를 선택해 주세요`);
        }
      } catch (err) {
        showToast('⚠️ 공시가 조회 중 오류가 발생했습니다.');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = '🔄 자동조회';
        }
      }
    }

    function applyPickedPriceToCard(idx) {
      const u = __lastFetchedPriceUnits[idx];
      const p = properties.find(item => item.id === __pricePickerTargetPropId);
      if (!u || !p) return;
      p.officialPrice = u.priceManwon;
      p.officialPriceDate = getTodayString();
      p.officialPriceType = u.priceType || 'apart';
      if (!p.building && u.building) p.building = u.building;
      saveData();
      closeModal('priceUnitPickerModal');
      renderApp();
      showToast(`🏛️ ${formatUnitPickerLabel(u)} 공시가 ${formatKoreanPrice(u.priceManwon)} · 126% ${formatKoreanPrice(u.price126Manwon)} 저장!`);
    }

    async function autoFetchOfficialPriceForCard(propId, btnEl) {
      const p = properties.find(item => item.id === propId);
      if (!p) return;
      if (btnEl) {
        btnEl.disabled = true;
        btnEl.textContent = '⏳ 조회중...';
      }
      try {
        const res = await lookupOfficialPricesByAddress({
          district: settings.baseDistrict || '',
          dong: p.dong,
          jibun: p.jibun,
          bDong: p.bDong,
          ho: p.ho
        });

        if (!res.ok) {
          showToast(`⚠️ ${res.error}`);
          return;
        }

        __lastFetchedPriceUnits = res.units;

        if (res.matched) {
          p.officialPrice = res.matched.priceManwon;
          p.officialPriceDate = getTodayString();
          p.officialPriceType = res.matched.priceType || res.priceType || 'apart';
          if (!p.building && res.matched.building) p.building = res.matched.building;
          saveData();
          renderApp();
          const kindPrefix = (p.officialPriceType === 'indvd') ? '🏠 단독/다가구(전체) ' : '🏛️ ';
          showToast(`${kindPrefix}${res.matched.stdrYear}년 공시가 ${formatKoreanPrice(res.matched.priceManwon)} · 126% ${formatKoreanPrice(res.matched.price126Manwon)}`);
        } else {
          __pricePickerTargetPropId = p.id;
          const titleEl = document.getElementById('pricePickerModalTitle');
          const subEl = document.getElementById('pricePickerModalSub');
          const listEl = document.getElementById('pricePickerModalList');
          const addrTitle = `${p.dong === OTHER_DONG_KEY ? '기타' : p.dong} ${p.jibun}${p.ho ? ' ' + p.ho : ''}`;
          if (titleEl) titleEl.textContent = `🏛️ ${addrTitle} 호수 선택`;
          if (subEl) {
            subEl.innerHTML = `<b>${escapeHtml(res.units[0]?.building || '건물')}</b> (${res.stdrYear}년 기준 · ${res.units.length}세대)에서 해당 호수를 터치하면 공시가와 126%가 자동 저장됩니다.`;
          }
          if (listEl) {
            listEl.innerHTML = res.units.slice(0, 100).map((u, idx) => `
              <button type="button" class="price-unit-option-btn" onclick="applyPickedPriceToCard(${idx})">
                <span class="price-unit-option-left">
                  ${escapeHtml(formatUnitPickerLabel(u))}
                  <small>${escapeHtml(u.typeName)}${u.area ? ` · 전용 ${u.area}㎡` : ''}</small>
                </span>
                <span class="price-unit-option-right">
                  <span class="p-main">공시 ${formatKoreanPrice(u.priceManwon)}</span>
                  <span class="p-126">126% ${formatKoreanPrice(u.price126Manwon)}</span>
                </span>
              </button>
            `).join('');
          }
          openModal('priceUnitPickerModal');
        }
      } catch (err) {
        showToast('⚠️ 공시가 조회 중 오류가 발생했습니다.');
      } finally {
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.textContent = '🔄 자동조회';
        }
      }
    }

    function copyFormAddressForLookup() {
      const dong = (document.getElementById('formDong')?.value || '').trim();
      const jibun = (document.getElementById('formJibun')?.value || '').trim();
      const bDong = (document.getElementById('formBDong')?.value || '').trim();
      const ho = (document.getElementById('formHo')?.value || '').trim();
      const fullAddr = buildFullAddressText(dong, jibun, bDong, ho);
      if (fullAddr && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(fullAddr).then(() => {
          showToast(`📋 주소 복사 완료! 공시가 알리미에서 조회하세요`);
        }).catch(() => {});
      }
      return true;
    }

    function cyclePropertyGuaranteeStatus(propId, field) {
      const p = properties.find(item => item.id === propId);
      if (!p) return;
      if (field !== 'lhShStatus' && field !== 'hugStatus') return;
      const cur = normalizeGuaranteeStatus(p[field], false);
      const nextIdx = (GUARANTEE_STATUS_CYCLE.indexOf(cur) + 1) % GUARANTEE_STATUS_CYCLE.length;
      const nextVal = GUARANTEE_STATUS_CYCLE[nextIdx];
      p[field] = nextVal;
      saveData();
      renderApp();
      const title = field === 'lhShStatus' ? 'LH/SH' : 'HUG';
      const meta = GUARANTEE_STATUS_META[nextVal];
      showToast(`${title}: ${meta.icon} ${meta.label}`);
    }

    function promptEditOfficialPrice(propId) {
      const p = properties.find(item => item.id === propId);
      if (!p) return;
      const currentVal = p.officialPrice > 0 ? String(p.officialPrice) : '';
      const unitLabel = `${p.dong === OTHER_DONG_KEY ? '기타' : p.dong} ${p.jibun}${p.ho ? ' ' + p.ho : ''}`;
      const input = prompt(
        `🏛️ [${unitLabel}] 공시가격을 만원 단위로 입력해 주세요.\n(예: 1억 5,000만원 ➜ 15000 / 삭제하려면 0 또는 빈칸)`,
        currentVal
      );
      if (input === null) return;
      const trimmed = input.trim().replace(/,/g, '');
      if (trimmed === '' || trimmed === '0') {
        p.officialPrice = 0;
        p.officialPriceDate = '';
        saveData();
        renderApp();
        showToast('🏛️ 공시가가 초기화되었습니다.');
        return;
      }
      const num = parseInt(trimmed, 10);
      if (!Number.isFinite(num) || num < 0) {
        alert('숫자만 입력해 주세요. (예: 15000)');
        return;
      }
      if (num >= 10000000) {
        alert('만원 단위로 입력해 주세요. (예: 1억 5,000만원 ➜ 15000)');
        return;
      }
      p.officialPrice = num;
      p.officialPriceDate = getTodayString();
      saveData();
      renderApp();
      const p126 = calcOfficialPrice126(num);
      showToast(`🏛️ 공시가 ${formatKoreanPrice(num)} · 126% ${formatKoreanPrice(p126)} (${p.officialPriceDate} 기록)`);
    }

    function renderUnitGuaranteeBox(p) {
      const hasPrice = Number(p.officialPrice) > 0;
      const isIndvd = p.officialPriceType === 'indvd';
      const p126 = hasPrice ? calcOfficialPrice126(p.officialPrice) : 0;
      const cycle = hasPrice ? getOfficialPriceCycleInfo(p.officialPriceDate) : null;
      const dateTagHtml = (hasPrice && cycle)
        ? (cycle.needsUpdate
            ? `<span class="price-date-badge is-stale" title="매년 4월 말 새 공시가격 공시 후 갱신 권장">🔄 ${cycle.cycleYear} 갱신필요${cycle.shortDate ? ` (${cycle.shortDate})` : ''}</span>`
            : `<span class="price-date-badge" title="최신 공시가격 확인일">📅 ${cycle.shortDate}</span>`)
        : '';
      const lhStatus = normalizeGuaranteeStatus(p.lhShStatus, p.lhShOk);
      const hugStatus = normalizeGuaranteeStatus(p.hugStatus, p.hugOk);
      const lhMeta = GUARANTEE_STATUS_META[lhStatus];
      const hugMeta = GUARANTEE_STATUS_META[hugStatus];
      return `
        <div class="unit-guarantee-box">
          <div class="unit-guarantee-price-row">
            <div class="unit-guarantee-price-vals">
              ${hasPrice ? `
                <span class="unit-price-chip ${isIndvd ? 'is-indvd' : ''}">${isIndvd ? '🏠 개별주택(전체)' : '🏛️ 공시가'} ${formatKoreanPrice(p.officialPrice)}</span>
                <span class="unit-price-chip is-126">126% ${formatKoreanPrice(p126)}</span>
                ${dateTagHtml}
              ` : `
                <span style="color:#64748b; font-weight:700;">🏛️ 공시가 미입력</span>
              `}
            </div>
            <div class="unit-price-actions">
              ${(!hasPrice || (cycle && cycle.needsUpdate)) ? `
                <button type="button" class="unit-price-autofetch-btn" onclick="autoFetchOfficialPriceForCard('${p.id}', this)" title="국토부 공시가격 자동 조회">
                  🔄 ${hasPrice ? '자동갱신' : '자동조회'}
                </button>
              ` : ''}
              <button type="button" class="unit-price-edit-btn" onclick="promptEditOfficialPrice('${p.id}')">
                ${hasPrice ? '✏️ 수정' : '➕ 직접입력'}
              </button>
            </div>
          </div>
          <div class="unit-guarantee-checks-row">
            <button type="button" class="unit-status-pill status-${lhStatus}" onclick="cyclePropertyGuaranteeStatus('${p.id}', 'lhShStatus')" title="터치하여 상태 변경 (미확인 ➜ 가능 ➜ 불가)">
              <span>${lhMeta.icon}</span>
              <span>LH/SH ${lhMeta.label}</span>
            </button>
            <button type="button" class="unit-status-pill status-${hugStatus}" onclick="cyclePropertyGuaranteeStatus('${p.id}', 'hugStatus')" title="터치하여 상태 변경 (미확인 ➜ 가능 ➜ 불가)">
              <span>${hugMeta.icon}</span>
              <span>HUG ${hugMeta.label}</span>
            </button>
          </div>
        </div>
      `;
    }

    function previewAddressOnMap(e) {
      const dong = document.getElementById('formDong').value.trim();
      const jibun = document.getElementById('formJibun').value.trim();
      if (!jibun) {
        if (e) e.preventDefault();
        showToast(dong === OTHER_DONG_KEY ? '먼저 타지역 전체 주소를 입력해 주세요.' : '먼저 지번을 입력해 주세요.');
        document.getElementById('formJibun').focus();
        return false;
      }
      const linkEl = document.getElementById('btnPreviewMap');
      if (linkEl) {
        linkEl.href = buildNaverMapUrl(dong, jibun);
      }
      return true;
    }

    function onSearchInputChanged() {
      const input = document.getElementById('searchInput');
      const clearBtn = document.getElementById('btnSearchClear');
      if (clearBtn) {
        clearBtn.style.display = input.value.trim().length > 0 ? 'inline-flex' : 'none';
      }
      renderApp();
    }

    function clearSearchInput() {
      const input = document.getElementById('searchInput');
      const clearBtn = document.getElementById('btnSearchClear');
      input.value = '';
      if (clearBtn) clearBtn.style.display = 'none';
      input.focus();
      renderApp();
    }

    function renderApp() {
      renderDongPills();
      renderShowingSessionBar();
      renderShowingActiveBanner();

      const container = document.getElementById('addressCardsList');
      const searchWord = document.getElementById('searchInput').value.trim().toLowerCase();
      const today = getTodayString();

      const currentSession = activeSessionId ? showingSessions.find(s => s.id === activeSessionId) : null;

      const configuredDongs = getConfiguredDongs();

      // Filter properties
      let list = properties.filter(p => {
        if (currentDongFilter === 'ARCHIVED') {
          if (!p.isArchived) return false;
        } else {
          if (p.isArchived) return false;
          if (currentDongFilter === OTHER_DONG_KEY) {
            if (p.dong !== OTHER_DONG_KEY && configuredDongs.includes(p.dong)) return false;
          } else if (currentDongFilter !== 'ALL' && p.dong !== currentDongFilter) {
            return false;
          }
        }

        if (searchWord) {
          const lhSt = normalizeGuaranteeStatus(p.lhShStatus, p.lhShOk);
          const hugSt = normalizeGuaranteeStatus(p.hugStatus, p.hugOk);
          const lhToken = lhSt === 'possible' ? 'lh sh lh/sh lh가능 sh가능 lh 가능 sh 가능 전세임대' : (lhSt === 'impossible' ? 'lh불가 sh불가 lh 불가 sh 불가' : '');
          const hugToken = hugSt === 'possible' ? 'hug 허그 hug가능 허그가능 hug 가능 허그 가능 보증보험' : (hugSt === 'impossible' ? 'hug불가 허그불가 hug 불가 허그 불가' : '');
          const guaranteeTokens = `${lhToken} ${hugToken}`;
          const matchAddr = `${p.dong} ${p.jibun} ${p.bDong || ''} ${p.ho || ''} ${p.building || ''} ${p.tenantName || ''} ${p.tenantPhone || ''} ${p.propMemo || ''} ${guaranteeTokens}`.toLowerCase();
          if (matchAddr.includes(searchWord)) return true;
          const pShows = showings.filter(s => s.propertyId === p.id);
          const matchClient = pShows.some(s => (s.clientName || '').toLowerCase().includes(searchWord) || (s.clientPhone || '').includes(searchWord));
          return matchClient;
        }
        return true;
      });

      if (list.length === 0) {
        const activeCount = properties.filter(p => !p.isArchived).length;
        const countEl = document.getElementById('propCount');
        if (currentDongFilter === 'ARCHIVED') {
          countEl.innerHTML = `📦 보관된 매물: <b style="color:#64748b;">0개</b>`;
        } else {
          countEl.innerHTML = `📦 보관함: <b style="color:#2563eb;">${activeCount}</b> / ${MAX_FREE_PROPERTIES}개 <span style="font-size:11px; color:#64748b; font-weight:normal;">(무료 플랜)</span>`;
        }
        if (configuredDongs.length === 0 && properties.length === 0) {
          container.innerHTML = `
            <div style="text-align:center; padding: 36px 20px; background:#ffffff; border-radius:14px; border:1.5px dashed #cbd5e1; margin-top:10px;">
              <div style="font-size:38px; margin-bottom:8px;">📍</div>
              <h3 style="font-size:16px; font-weight:800; color:#1e293b; margin-bottom:6px;">활동 지역(동)을 먼저 설정해 주세요</h3>
              <p style="font-size:13px; color:#64748b; line-height:1.5; margin-bottom:16px;">
                현재 등록된 활동 동이 없습니다.<br>
                자주 활동하시는 구/동을 등록하시면 매물 관리와 주소 입력이 훨씬 편리해집니다.
              </p>
              <button type="button" onclick="openSettingsModal()" style="background:#1d4ed8; color:white; border:none; padding:10px 18px; border-radius:8px; font-size:13.5px; font-weight:800; cursor:pointer;">
                ⚙️ 활동 지역 설정하러 가기
              </button>
            </div>
          `;
        } else {
          const rawSearchWord = document.getElementById('searchInput').value.trim();
          const targetDong = (currentDongFilter !== 'ALL' && currentDongFilter !== 'ARCHIVED') ? currentDongFilter : (configuredDongs[0] || OTHER_DONG_KEY);
          const escapedSearchWord = escapeHtml(rawSearchWord);
          
          if (rawSearchWord) {
            container.innerHTML = `
              <div style="text-align:center; padding: 40px 16px; background:#ffffff; border-radius:16px; border:1.5px dashed #cbd5e1; margin-top:8px; box-shadow:0 2px 8px rgba(0,0,0,0.03);">
                <div style="font-size:38px; margin-bottom:10px;">🔍</div>
                <h3 style="font-size:16px; font-weight:800; color:#1e293b; margin-bottom:6px;">
                  '<span style="color:#2563eb;">${escapedSearchWord}</span>' 등록 매물이 없습니다
                </h3>
                <p style="font-size:13px; color:#64748b; line-height:1.5; margin-bottom:18px;">
                  새로운 매물인가요? 입력하신 주소로 바로 등록할 수 있습니다.
                </p>
                <button type="button" onclick="openNewPropertyModal('${escapeJsStr(targetDong)}', '${escapeJsStr(rawSearchWord)}')" style="
                  width: 100%;
                  max-width: 320px;
                  background: #2563eb;
                  color: #ffffff;
                  border: none;
                  padding: 13px 18px;
                  border-radius: 10px;
                  font-size: 14.5px;
                  font-weight: 800;
                  cursor: pointer;
                  display: inline-flex;
                  align-items: center;
                  justify-content: center;
                  gap: 8px;
                  box-shadow: 0 4px 12px rgba(37,99,235,0.25);
                ">
                  <span>➕</span>
                  <span>'${escapedSearchWord}' 새 매물 바로 등록</span>
                </button>
              </div>
            `;
          } else {
            container.innerHTML = `
              <div style="text-align:center; padding: 40px 16px; background:#ffffff; border-radius:16px; border:1.5px dashed #cbd5e1; margin-top:8px;">
                <div style="font-size:38px; margin-bottom:10px;">${currentDongFilter === OTHER_DONG_KEY ? '🌐' : '🏡'}</div>
                <h3 style="font-size:16px; font-weight:800; color:#1e293b; margin-bottom:6px;">${currentDongFilter === OTHER_DONG_KEY ? '등록된 기타(타지역) 매물이 없습니다' : '등록된 집이 없습니다'}</h3>
                <p style="font-size:13px; color:#64748b; line-height:1.5; margin-bottom:18px;">
                  ${currentDongFilter === OTHER_DONG_KEY ? '설정한 활동 지역 외 다른 구/동의 매물도 전체 주소를 입력해 지도와 함께 관리할 수 있습니다.' : '첫 번째 매물 주소를 등록하고 현장 쇼잉을 관리해보세요.'}
                </p>
                <button type="button" onclick="openNewPropertyModal('${escapeJsStr(targetDong)}', '')" style="
                  width: 100%;
                  max-width: 280px;
                  background: #2563eb;
                  color: #ffffff;
                  border: none;
                  padding: 13px 18px;
                  border-radius: 10px;
                  font-size: 14.5px;
                  font-weight: 800;
                  cursor: pointer;
                  display: inline-flex;
                  align-items: center;
                  justify-content: center;
                  gap: 8px;
                  box-shadow: 0 4px 12px rgba(37,99,235,0.25);
                ">
                  <span>➕</span>
                  <span>${currentDongFilter === OTHER_DONG_KEY ? '타지역(기타) 매물 등록하기' : '새 매물 등록하기'}</span>
                </button>
              </div>
            `;
          }
        }
        return;
      }

      // Active properties count (excluding archived ones)
      const activeCount = properties.filter(p => !p.isArchived).length;
      const countEl = document.getElementById('propCount');
      if (currentDongFilter === 'ARCHIVED') {
        countEl.innerHTML = `📦 보관된 매물: <b style="color:#64748b;">${list.length}개</b>`;
      } else {
        let countColor = '#2563eb';
        if (activeCount >= MAX_FREE_PROPERTIES) countColor = '#dc2626';
        else if (activeCount >= 80) countColor = '#d97706';
        countEl.innerHTML = `📦 보관함: <b style="color:${countColor};">${activeCount}</b> / ${MAX_FREE_PROPERTIES}개 <span style="font-size:11px; color:#64748b; font-weight:normal;">(무료 플랜)</span>`;
      }

      // GROUPING LOGIC: Group by (dong + '___' + jibun)
      const complexMap = new Map();
      list.forEach(p => {
        const key = `${p.dong}___${p.jibun}`;
        if (!complexMap.has(key)) {
          complexMap.set(key, {
            dong: p.dong,
            jibun: p.jibun,
            building: p.building || '',
            props: []
          });
        }
        const group = complexMap.get(key);
        if (!group.building && p.building) {
          group.building = p.building;
        }
        group.props.push(p);
      });

      const complexList = Array.from(complexMap.values());

      // Helper to find nearest upcoming showing for any prop in complex
      function getNearestUpcomingShowing(props) {
        const allShows = [];
        props.forEach(p => {
          showings.filter(s => s.propertyId === p.id && s.date >= today).forEach(s => {
            allShows.push({ s, prop: p });
          });
        });
        if (allShows.length === 0) return null;
        allShows.sort((a, b) => (a.s.date + a.s.time).localeCompare(b.s.date + b.s.time));
        return allShows[0];
      }

      // Sort Complex List
      // 0순위: 상단 고정 매물(1팀 파랑 > 2팀 초록 > 3팀 주황)이 있는 단지 최상단 우선 정렬!
      complexList.sort((a, b) => {
        const getMinPinPriority = (props) => {
          let minPri = 99;
          props.forEach(p => {
            const color = p.pinColor || ((p.isPinned || p.needsSettlement) ? 'blue' : '');
            if (color === 'blue') minPri = Math.min(minPri, 1);
            else if (color === 'green') minPri = Math.min(minPri, 2);
            else if (color === 'orange') minPri = Math.min(minPri, 3);
          });
          return minPri;
        };

        const aPri = getMinPinPriority(a.props);
        const bPri = getMinPinPriority(b.props);
        if (aPri !== bPri) {
          return aPri - bPri;
        }

        if (currentSortBy === 'schedule') {
          const aUp = getNearestUpcomingShowing(a.props);
          const bUp = getNearestUpcomingShowing(b.props);
          if (aUp && bUp) {
            return (aUp.s.date + aUp.s.time).localeCompare(bUp.s.date + bUp.s.time);
          }
          if (aUp && !bUp) return -1;
          if (!aUp && bUp) return 1;
        }
        if (a.dong === OTHER_DONG_KEY && b.dong !== OTHER_DONG_KEY) return 1;
        if (a.dong !== OTHER_DONG_KEY && b.dong === OTHER_DONG_KEY) return -1;
        return `${a.dong} ${a.jibun}`.localeCompare(`${b.dong} ${b.jibun}`, 'ko');
      });

      // RENDER ALL COMPLEXES
      let html = '';

      // 검색어가 입력되어 있는 경우: 검색어 기반 즉시 새 매물 등록 배너 추가!
      const rawSearchWord = document.getElementById('searchInput').value.trim();
      if (rawSearchWord) {
        const targetDong = (currentDongFilter !== 'ALL' && currentDongFilter !== 'ARCHIVED') ? currentDongFilter : (configuredDongs[0] || OTHER_DONG_KEY);
        const escapedWord = escapeHtml(rawSearchWord);
        // 만약 숫자로만 끝나는 경우 자동으로 '-'를 붙여주어 편리하게 완성하도록 유도 (단, 기타 타지역일 때는 그대로 유지)
        const presetJibun = (targetDong !== OTHER_DONG_KEY && /^\d+$/.test(rawSearchWord)) ? `${rawSearchWord}-` : rawSearchWord;
        const escapedPresetJibun = escapeHtml(presetJibun);
        const targetDongLabel = targetDong === OTHER_DONG_KEY ? '🌐 기타 ' : (targetDong ? escapeHtml(targetDong) + ' ' : '');

        html += `
          <div style="background:#eff6ff; border:1.5px dashed #3b82f6; border-radius:12px; padding:11px 14px; margin-bottom:12px; display:flex; align-items:center; justify-content:space-between; gap:10px; box-shadow:0 2px 6px rgba(59,130,246,0.08);">
            <div style="min-width:0;">
              <div style="font-size:13px; font-weight:800; color:#1d4ed8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                찾으시는 물건이 목록에 없나요?
              </div>
              <div style="font-size:12px; color:#475569; margin-top:2px;">
                <b style="color:#2563eb;">[${targetDongLabel}${escapedPresetJibun}]</b> 주소로 바로 등록
              </div>
            </div>
            <button type="button" onclick="openNewPropertyModal('${escapeJsStr(targetDong)}', '${escapeJsStr(presetJibun)}')" style="background:#2563eb; color:#ffffff; border:none; padding:7px 12px; border-radius:8px; font-size:12.5px; font-weight:800; cursor:pointer; flex-shrink:0; box-shadow:0 2px 6px rgba(37,99,235,0.25); display:inline-flex; align-items:center; gap:4px;">
              <span>➕</span>
              <span>새 매물 등록</span>
            </button>
          </div>
        `;
      }

      complexList.forEach(complex => {
        const naverUrl = buildNaverMapUrl(complex.dong, complex.jibun);
        
        // Nearest showing badge for the whole complex (if any)
        const nearestComplexShow = getNearestUpcomingShowing(complex.props);
        const complexBadge = nearestComplexShow ? `
          <span style="display:inline-flex; align-items:center; gap:4px; background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; font-size:12px; font-weight:800; padding:2px 8px; border-radius:6px; margin-left:4px;">
            ⏰ ${formatDateLabel(nearestComplexShow.s.date)} ${nearestComplexShow.s.time} (${nearestComplexShow.prop.bDong && nearestComplexShow.prop.bDong !== '0' ? nearestComplexShow.prop.bDong + ' ' : ''}${nearestComplexShow.prop.ho || ''})
          </span>
        ` : '';

        // 상단 고정 대상 호수 목록 체크
        const settlementUnits = complex.props.filter(p => p.pinColor || p.isPinned || p.needsSettlement);
        const hasSettlement = settlementUnits.length > 0;
        const settlementSummaryBadge = hasSettlement ? `
          <div style="margin-top:6px; display:inline-flex; align-items:center; flex-wrap:wrap; gap:6px; background:#f8fafc; border:1px solid #cbd5e1; padding:4px 10px; border-radius:8px;">
            <span style="font-size:12px; font-weight:800; color:#334155;">📌 상단 고정:</span>
            ${settlementUnits.map(su => {
              const uColor = su.pinColor || 'blue';
              const team = PIN_TEAMS[uColor] || PIN_TEAMS.blue;
              return `
                <button type="button" onclick="focusAndHighlightUnit('${su.id}')" style="background:${team.cardBg}; border:1px solid ${team.lightBorder}; color:${team.lightText}; font-size:11.5px; font-weight:800; padding:2px 8px; border-radius:5px; cursor:pointer;">
                  👉 ${su.bDong && su.bDong !== '0' ? su.bDong + ' ' : ''}${su.ho || '호수미입력'} (${team.name.split('(')[0]})
                </button>
              `;
            }).join('')}
          </div>
        ` : '';

        // Group props by building Dong (bDong)
        // bDong: '0' means general villa/single building without specific dong name
        const dongMap = new Map();
        complex.props.forEach(p => {
          const bDong = (p.bDong && p.bDong.trim() !== '') ? p.bDong.trim() : '0';
          if (!dongMap.has(bDong)) {
            dongMap.set(bDong, []);
          }
          dongMap.get(bDong).push(p);
        });

        // Sort dongs: '0' first, or alphanumerical (101동, 102동)
        const sortedDongs = Array.from(dongMap.keys()).sort((a, b) => {
          if (a === '0') return -1;
          if (b === '0') return 1;
          return a.localeCompare(b, undefined, { numeric: true });
        });

        // Common building name or fallback
        const complexBuildingName = complex.building || (complex.props.find(p => p.building)?.building || '');

        // 건물 대표 임대인 정보 조회
        const repProp = complex.props.find(p => p.isBuildingRep && p.ownerPhone);
        const repBadge = repProp ? `
          <a href="tel:${repProp.ownerPhone}" class="complex-rep-badge" title="클릭 시 건물 대표 임대인(${escapeHtml(repProp.ownerName || '임대인')}: ${repProp.ownerPhone})에게 바로 전화 연결됩니다" onclick="event.stopPropagation();" style="display:inline-flex; align-items:center; gap:3px; background:#eff6ff; color:#1d4ed8; border:1px solid #93c5fd; font-size:12px; font-weight:800; padding:2px 7px; border-radius:6px; text-decoration:none; vertical-align:middle; margin-left:4px;">
            <span>👑 대표: ${escapeHtml(repProp.ownerName || '임대인')}</span>
            <span style="font-size:11px; color:#2563eb;">📞</span>
          </a>
        ` : '';

        html += `
          <div class="complex-card ${hasSettlement ? 'has-utility-settlement' : ''}">
            <!-- Complex Top Header (주소 + 건물명 한 줄 통합 & 주소 클릭 시 지도 연동) -->
            <div class="complex-header">
              <div class="complex-top-row">
                <div class="complex-addr-title">
                  <span class="star-bullet" style="${hasSettlement ? 'color:#6366f1;' : ''}">${hasSettlement ? '📌' : '★'}</span>
                  <a href="${naverUrl}" target="_blank" rel="noopener noreferrer" class="complex-addr-link" title="터치하면 네이버 지도로 열립니다">
                    <span class="addr-dong-badge" style="${hasSettlement ? 'background:#4f46e5; color:#ffffff;' : (complex.dong === OTHER_DONG_KEY ? 'background:#fef3c7; color:#92400e; border:1px solid #fcd34d;' : '')}">${complex.dong === OTHER_DONG_KEY ? '🌐 기타' : escapeHtml(complex.dong)}</span>
                    <span style="text-decoration: underline; text-underline-offset: 3px; text-decoration-color: #94a3b8;">${escapeHtml(complex.jibun)}</span>
                    ${complexBuildingName ? `<span style="font-size: 15px; font-weight: 800; color: #3b82f6; margin-left: 2px;">(${escapeHtml(complexBuildingName)})</span>` : ''}
                  </a>
                  ${repBadge}
                  ${complexBadge}
                </div>
              </div>
              ${settlementSummaryBadge}
            </div>

            <!-- Building Dong Groups -->
            <div class="complex-dongs-container">
        `;

        sortedDongs.forEach(bDong => {
          const allPropsInDong = dongMap.get(bDong);
          // Common password for this dong (shared among units)
          const dongCommonPw = allPropsInDong.find(p => p.commonPw && p.commonPw.trim() !== '')?.commonPw || '';
          const isRealDong = (bDong !== '0');

          // 진짜 호수(유닛) 매물만 필터링 (호수가 있는 매물이 1개라도 있으면, 호수 없는 껍데기 카드는 목록에서 자동 숨김)
          const realUnitProps = allPropsInDong.filter(p => p.ho && p.ho.trim() !== '');
          const propsInDong = realUnitProps.length > 0 ? realUnitProps : allPropsInDong;

          html += `
            <div class="dong-group-section">
              <!-- Dong Header (동/매물 수 + 호수 추가 버튼) -->
              <div class="dong-group-header">
                <div style="display:flex; align-items:center; gap:6px; min-width:0;">
                  ${isRealDong ? `
                    <span class="dong-group-badge">🏢 ${escapeHtml(bDong)}</span>
                    <span style="font-size:12px; color:#64748b;">(매물 ${propsInDong.length}건)</span>
                  ` : `
                    <span style="font-size:13px; font-weight:800; color:#334155;">🏠 매물 ${propsInDong.length}건</span>
                  `}
                </div>
                <button type="button" onclick="openNewPropertyModal('${escapeJsStr(complex.dong)}', '${escapeJsStr(complex.jibun)}', '${isRealDong ? escapeJsStr(bDong) : ''}', '${escapeJsStr(complexBuildingName)}', '${escapeJsStr(dongCommonPw)}')" style="background:#ffffff; border:1px solid #93c5fd; color:#2563eb; font-size:11.5px; font-weight:800; padding:3px 8px; border-radius:6px; cursor:pointer; flex-shrink:0;">
                  ➕ 호수 추가
                </button>
              </div>
              <!-- Common Entrance Password Dedicated Bar (현장 시인성 강조) -->
              <div class="dong-common-pw-bar ${dongCommonPw ? '' : 'is-empty'}" onclick="promptEditDongCommonPw('${escapeJsStr(complex.dong)}', '${escapeJsStr(complex.jibun)}', '${escapeJsStr(bDong)}', '${escapeJsStr(dongCommonPw)}')" title="터치하여 공동현관 비번 수정">
                <div class="dong-common-pw-main">
                  <span class="dong-common-pw-label">🔑 공동현관</span>
                  <span class="dong-common-pw-value">${dongCommonPw ? escapeHtml(dongCommonPw) : '미등록'}</span>
                </div>
                <span class="dong-common-pw-edit">${dongCommonPw ? '✏️ 수정' : '✏️ 등록'}</span>
              </div>

              <!-- Units inside this Dong -->
              <div class="dong-units-list">
          `;

          // Sort units by ho (e.g. 101호, 201호, 302호)
          propsInDong.sort((a, b) => (a.ho || '').localeCompare(b.ho || '', undefined, { numeric: true }));

          propsInDong.forEach(p => {
            // Unit showings
            const pShows = showings.filter(s => s.propertyId === p.id);
            const upcomingShows = pShows
              .filter(s => s.date >= today)
              .sort((a,b) => (a.date + a.time).localeCompare(b.date + b.time));
            const pastShows = pShows
              .filter(s => s.date < today)
              .sort((a,b) => (b.date + b.time).localeCompare(a.date + a.time));

            const nearestShowing = upcomingShows[0];
            const unitScheduleBadge = nearestShowing ? `
              <span style="display:inline-flex; align-items:center; gap:3px; background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; font-size:11.5px; font-weight:800; padding:2px 7px; border-radius:5px;">
                ⏰ ${formatDateLabel(nearestShowing.date)} ${nearestShowing.time}
              </span>
            ` : '';

            const activePinColor = p.pinColor || ((p.isPinned || p.needsSettlement) ? 'blue' : '');
            const isSettlement = !!activePinColor;
            const currentPinTeam = activePinColor ? PIN_TEAMS[activePinColor] : null;

            let settlementBadge = '';
            if (currentPinTeam) {
              settlementBadge = `
                <button type="button" onclick="togglePinColor('${p.id}')" title="클릭 시 팀 변경 또는 해제 (1팀 ➜ 2팀 ➜ 3팀 ➜ 해제)" style="display:inline-flex; align-items:center; gap:4px; background:${currentPinTeam.bg}; color:${currentPinTeam.textColor}; border:1px solid ${currentPinTeam.borderColor}; font-size:12px; font-weight:800; padding:3px 9px; border-radius:6px; cursor:pointer; box-shadow:0 2px 5px rgba(0,0,0,0.15);">
                  ${currentPinTeam.badgeText}
                </button>
              `;
            } else {
              settlementBadge = `
                <button type="button" onclick="togglePinColor('${p.id}')" title="목록 최상단에 상단 고정 (클릭 시 1팀/2팀/3팀 선택)" style="display:inline-flex; align-items:center; gap:3px; background:#f8fafc; color:#475569; border:1px solid #cbd5e1; font-size:11.5px; font-weight:700; padding:3px 8px; border-radius:6px; cursor:pointer;">
                  📌 상단 고정
                </button>
              `;
            }

            const unitItemBorderColor = currentPinTeam ? currentPinTeam.borderColor : '';
            const unitItemBg = currentPinTeam ? currentPinTeam.cardBg : '';
            const hasGuaranteeInfo = (Number(p.officialPrice) > 0) || (normalizeGuaranteeStatus(p.lhShStatus, p.lhShOk) !== 'unknown') || (normalizeGuaranteeStatus(p.hugStatus, p.hugOk) !== 'unknown');

            html += `
              <div class="unit-card-item ${isSettlement ? 'is-utility-settlement' : ''}" id="unitCard_${p.id}" style="${isSettlement ? `background:${unitItemBg} !important; border-left:4px solid ${unitItemBorderColor} !important;` : ''}">
                <!-- Unit Header Row (Ho, Door PW, Schedule badge, Settlement badge) -->
                <div class="unit-header-row">
                  <div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
                    <span class="unit-ho-tag" style="${isSettlement ? `background:${currentPinTeam.cardBg}; color:${currentPinTeam.lightText}; border-color:${currentPinTeam.lightBorder}; font-weight:900;` : (p.ho ? '' : 'background:#eff6ff; color:#1e40af; border-color:#bfdbfe;')}">${p.ho ? `🚪 ${escapeHtml(p.ho)}` : (isRealDong ? `🏢 ${escapeHtml(bDong)}` : '🏢 건물')}</span>
                    ${settlementBadge}
                    ${unitScheduleBadge}
                  </div>
                  <div class="unit-door-pw">
                    ${p.ho ? '세대 도어락' : '🔑 공동현관'}: ${(() => {
                      const pwVal = p.ho ? p.doorPw : (p.commonPw || p.doorPw);
                      return pwVal
                        ? `<span>${escapeHtml(pwVal)}</span>`
                        : `<span class="is-empty">미등록</span>`;
                    })()}
                  </div>
                </div>

                ${hasGuaranteeInfo ? renderUnitGuaranteeBox(p) : ''}

                <!-- Slim Accordion Toggle Button: 기본 상태는 깔끔하게 접어두고 필요시만 펼치기 -->
                <button type="button" class="btn-unit-toggle" id="toggleBtn_${p.id}" onclick="toggleUnitDetail('${p.id}')">
                  <span>📋 상세 정보 & 연락처</span>
                  <span id="toggleArrow_${p.id}" style="font-size:11px; color:#64748b;">▼ 펼치기</span>
                </button>

                <!-- Collapsible Detailed Area -->
                <div class="unit-collapsible-detail" id="unitDetail_${p.id}">
                  ${!hasGuaranteeInfo ? renderUnitGuaranteeBox(p) : ''}
                  <!-- Unit Contacts Row (Tenant & Owner Call Buttons) -->
                  <div class="unit-contacts-row">
                    ${p.tenantPhone ? `
                      <a href="tel:${p.tenantPhone}" class="btn-tenant-call" style="background:#e0f2fe; border:1px solid #bae6fd; border-radius:6px; padding:5px 10px; font-size:12px; font-weight:800; color:#0369a1; text-decoration:none;">📞 세입자(${escapeHtml(p.tenantName || '거주자')}) 통화</a>
                    ` : ''}
                    ${p.ownerPhone ? `
                      <a href="tel:${p.ownerPhone}" class="btn-owner-call" style="background:#fef3c7; border:1px solid #fde68a; border-radius:6px; padding:5px 10px; font-size:12px; font-weight:800; color:#92400e; text-decoration:none;">📞 ${p.isBuildingRep ? '👑 대표 ' : ''}${escapeHtml(p.ownerName || '임대인')} 통화</a>
                    ` : ''}
                    ${!p.tenantPhone && !p.ownerPhone ? `<span style="font-size:12px; color:#94a3b8;">등록된 세입자/임대인 연락처 없음</span>` : ''}
                  </div>

                  <!-- Unit Special Memo (if any) -->
                  ${p.propMemo ? `
                    <div class="unit-memo-box">
                      <span style="font-size:14px; line-height:1;">💡</span>
                      <span style="flex:1; line-height:1.4;">${escapeHtml(p.propMemo)}</span>
                    </div>
                  ` : ''}

                  <!-- Unit Actions Row: 수정/정리 버튼을 깔끔하게 배치 -->
                  <div class="unit-actions-row" style="justify-content: flex-end;">
                    <div style="display:flex; gap:6px; align-items:center;">
                      <button class="btn-mini-act" onclick="openEditPropertyModal('${p.id}')">✏️ 호수 정보/비번 수정</button>
                      ${p.isArchived ? `
                        <button class="btn-mini-act" onclick="restoreProperty('${p.id}')" style="color:#047857; background:#dcfce7; border:1px solid #86efac; font-size:12px; font-weight:800; padding:3px 9px; border-radius:6px;">♻️ 메인으로 살리기</button>
                        <button class="btn-mini-act" onclick="openOrganizeModal('${p.id}')" style="color:#dc2626; border:1px solid #fecaca; font-size:11px; padding:3px 7px; border-radius:6px; background:#fff;">완전삭제</button>
                      ` : `
                        <button class="btn-mini-act" onclick="openOrganizeModal('${p.id}')" style="color:#64748b; border:1px solid #cbd5e1; font-size:11.5px; font-weight:700; padding:3px 8px; border-radius:6px; background:#fff;">📦 보관/삭제</button>
                      `}
                    </div>
                  </div>
                </div> <!-- .unit-collapsible-detail -->
              </div>
            `;
          });

          html += `
              </div> <!-- .dong-units-list -->
            </div> <!-- .dong-group-section -->
          `;
        });

        html += `
            </div> <!-- .complex-dongs-container -->
          </div> <!-- .complex-card -->
        `;
      });

      container.innerHTML = html;
    }

    /* ==========================================================================
       SHOWING SESSION & TAG ENGINE (손님별 쇼잉 바구니 및 투어 코스 로직)
       ========================================================================== */

    function openNewShowingSessionModal() {
      document.getElementById('sessionDate').value = getTodayString();
      document.getElementById('sessionTime').value = '14:00';
      document.getElementById('sessionPhone').value = '';
      document.getElementById('sessionClientName').value = '';
      document.getElementById('sessionMemo').value = '';
      openModal('newShowingSessionModal');
    }

    function createNewShowingSession(e) {
      if (e) e.preventDefault();
      const date = document.getElementById('sessionDate').value || getTodayString();
      const time = document.getElementById('sessionTime').value || '14:00';
      const rawPhone = document.getElementById('sessionPhone').value.trim();
      let clientName = document.getElementById('sessionClientName').value.trim();
      const memo = document.getElementById('sessionMemo').value.trim();

      if (!rawPhone) {
        alert('손님 전화번호(또는 뒷4자리)를 입력해 주세요.');
        return;
      }

      const phone = formatPhone(rawPhone);
      if (!clientName) clientName = '손님';

      const newSession = {
        id: 'sess-' + Date.now(),
        date: date,
        time: time,
        phone: phone,
        clientName: clientName,
        memo: memo,
        propertyIds: [],
        feedbackMap: {},
        status: 'active'
      };

      showingSessions.unshift(newSession);
      activeSessionId = newSession.id;
      saveData();
      closeModal('newShowingSessionModal');
      renderApp();
      showToast(`🏷️ [${phone} 손님] 쇼잉이 생성되었습니다! 보여줄 매물의 [+담기]를 누르세요.`);
    }

    function setActiveSession(sessionId, pushHistory = true) {
      if (sessionId === activeSessionId) return;
      activeSessionId = sessionId;
      // 손님을 새로 선택하면 처음에는 그 손님에게 담긴 집 보기 상태로 시작 (원하면 전체 보기로 둘러보며 담기 가능)
      if (sessionId) {
        const sess = showingSessions.find(s => s.id === sessionId);
        // 담긴 집이 없으면 바로 전체 매물 보면서 담기 모드로 전환
        if (!sess || !sess.propertyIds || sess.propertyIds.length === 0) {
          isFilteringSessionOnly = false;
        } else {
          isFilteringSessionOnly = true;
        }
      } else {
        isFilteringSessionOnly = false;
      }
      if (pushHistory) {
        history.pushState({ sessionId: sessionId, isFilteringSessionOnly: isFilteringSessionOnly }, '');
      }
      renderApp();
    }

    function toggleSessionFilterMode(onlySession) {
      isFilteringSessionOnly = onlySession;
      history.pushState({ sessionId: activeSessionId, isFilteringSessionOnly: isFilteringSessionOnly }, '');
      renderApp();
    }

    function renderShowingSessionBar() {
      const barEl = document.getElementById('showingSessionBar');
      if (!barEl) return;

      const pinnedList = properties.filter(p => !p.isArchived && (p.pinColor || p.isPinned || p.needsSettlement));
      
      if (pinnedList.length === 0) {
        barEl.innerHTML = `
          <div style="width:100%; display:flex; align-items:center; justify-content:space-between; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:8px 12px; font-size:12px; color:#64748b;">
            <div style="display:flex; align-items:center; gap:6px;">
              <span style="font-size:14px;">📌</span>
              <span>보여줄 집 카드에서 <b>[📌 상단 고정]</b>을 누르면 팀별(🔵/🟢/🟠)로 맨 위에 모입니다.</span>
            </div>
          </div>
        `;
        return;
      }

      const team1Count = pinnedList.filter(p => (p.pinColor || 'blue') === 'blue').length;
      const team2Count = pinnedList.filter(p => p.pinColor === 'green').length;
      const team3Count = pinnedList.filter(p => p.pinColor === 'orange').length;

      barEl.innerHTML = `
        <div style="width:100%; display:flex; align-items:center; justify-content:space-between; background:#ffffff; border:1.5px solid #cbd5e1; border-radius:10px; padding:7px 12px; box-shadow:0 1px 4px rgba(0,0,0,0.04); gap:6px; flex-wrap:wrap;">
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            <span style="font-size:12.5px; font-weight:800; color:#1e293b;">📌 상단 고정:</span>
            ${team1Count > 0 ? `<span style="background:#2563eb; color:#fff; font-size:11.5px; font-weight:800; padding:2px 7px; border-radius:12px;">🔵 1팀 ${team1Count}곳</span>` : ''}
            ${team2Count > 0 ? `<span style="background:#059669; color:#fff; font-size:11.5px; font-weight:800; padding:2px 7px; border-radius:12px;">🟢 2팀 ${team2Count}곳</span>` : ''}
            ${team3Count > 0 ? `<span style="background:#ea580c; color:#fff; font-size:11.5px; font-weight:800; padding:2px 7px; border-radius:12px;">🟠 3팀 ${team3Count}곳</span>` : ''}
          </div>
          <button type="button" onclick="clearAllPins()" style="background:#f1f5f9; color:#dc2626; border:1px solid #fca5a5; font-size:11.5px; font-weight:800; padding:3px 8px; border-radius:6px; cursor:pointer;" title="고정된 모든 매물 해제">
            ✕ 전체 해제
          </button>
        </div>
      `;
    }

    function renderShowingActiveBanner() {
      const container = document.getElementById('showingActiveBannerContainer');
      if (container) container.innerHTML = '';
    }

    function togglePropertyInActiveSession(propId) {
      if (!activeSessionId) {
        // 활성화된 세션이 없을 경우, 가장 최근 활성 세션이 있는지 확인하거나 새로 만들도록 유도
        const activeSessions = showingSessions.filter(s => s.status === 'active');
        if (activeSessions.length === 1) {
          activeSessionId = activeSessions[0].id;
        } else if (activeSessions.length > 1) {
          alert('상단에서 집을 보여줄 [손님]을 먼저 선택해 주세요!');
          return;
        } else {
          if (confirm('아직 등록된 손님이 없습니다.\n새 손님을 먼저 등록하시겠습니까?')) {
            openNewShowingSessionModal();
          }
          return;
        }
      }

      const session = showingSessions.find(s => s.id === activeSessionId);
      if (!session) return;

      if (!session.propertyIds) session.propertyIds = [];
      const idx = session.propertyIds.indexOf(propId);

      if (idx > -1) {
        session.propertyIds.splice(idx, 1);
        if (session.feedbackMap && session.feedbackMap[propId]) {
          delete session.feedbackMap[propId];
        }
        showToast(`[${session.phone}] 손님 목록에서 매물을 뺐습니다.`);
      } else {
        session.propertyIds.push(propId);
        showToast(`[${session.phone}] 손님에게 보여줄 집으로 담았습니다! (총 ${session.propertyIds.length}곳)`);
      }

      saveData();
      renderApp();
    }

    function renderUnitShowingBasketBtn(propId) {
      if (!activeSessionId) return '';

      const session = showingSessions.find(s => s.id === activeSessionId);
      if (!session) return '';

      const isIn = session.propertyIds && session.propertyIds.includes(propId);
      const phoneShort = session.phone && session.phone.length > 4 ? session.phone.slice(-4) : session.phone;

      return `
        <button type="button" class="showing-basket-btn ${isIn ? 'in-basket' : ''}" onclick="togglePropertyInActiveSession('${propId}')" title="${isIn ? '장바구니에서 빼기' : '이 손님 장바구니에 담기'}">
          <span>${isIn ? '✔️ 담김' : `🛒 ${phoneShort}에 담기`}</span>
        </button>
      `;
    }

    function renderUnitFeedbackInSession(propId) {
      if (!activeSessionId) return '';
      const session = showingSessions.find(s => s.id === activeSessionId);
      if (!session || !session.propertyIds.includes(propId)) return '';

      const feedback = (session.feedbackMap && session.feedbackMap[propId]) || '';

      return `
        <div class="showing-feedback-wrap">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span style="font-size:12px; font-weight:800; color:#1d4ed8;">💬 [${escapeHtml(session.phone)}] 손님 현장 반응/메모:</span>
            <button type="button" onclick="togglePropertyInActiveSession('${propId}')" style="background:none; border:none; color:#ef4444; font-size:11px; font-weight:800; cursor:pointer;">✕ 이 집 빼기</button>
          </div>
          <input type="text" class="showing-feedback-input" placeholder="예: 햇빛 잘 든다고 흡족해함, 보증금 500 조율 시 계약 의사 있음" value="${escapeHtml(feedback)}" oninput="updateSessionFeedback('${session.id}', '${propId}', this.value)">
        </div>
      `;
    }

    function updateSessionFeedback(sessionId, propId, text) {
      const session = showingSessions.find(s => s.id === sessionId);
      if (!session) return;
      if (!session.feedbackMap) session.feedbackMap = {};
      session.feedbackMap[propId] = text;
      saveData(false); // 입력 중 매 타이핑마다 스냅샷은 안 만들고 데이터만 가볍게 저장
    }

    function finishShowingSession(sessionId) {
      const session = showingSessions.find(s => s.id === sessionId);
      if (!session) return;

      const propCount = session.propertyIds ? session.propertyIds.length : 0;
      if (!confirm(`[${session.phone} 손님]의 집 안내를 완료 처리하시겠습니까?\n\n• 매물 목록에서 손님 선택이 해제됩니다.\n• 상담 내용과 현장 반응 메모는 기록 보관함에 안전하게 보관됩니다.`)) {
        return;
      }

      session.status = 'finished';
      session.finishedAt = new Date().toISOString();
      activeSessionId = null;
      saveData();
      renderApp();
      showToast(`🏁 [${session.phone} 손님] (${propCount}곳) 안내가 완료되어 안전하게 보관되었습니다!`);
    }

    function deleteShowingSession(sessionId) {
      const session = showingSessions.find(s => s.id === sessionId);
      if (!session) return;

      if (!confirm(`[${session.phone} 손님]을 정말 삭제하시겠습니까? (매물 원본은 전혀 삭제되지 않습니다)`)) {
        return;
      }

      showingSessions = showingSessions.filter(s => s.id !== sessionId);
      if (activeSessionId === sessionId) activeSessionId = null;
      saveData();
      renderApp();
      showToast('손님이 목록에서 삭제되었습니다.');
    }

    /* Modal: 지난 손님 안내/방문 기록 보관함 렌더링 */
    function openSessionHistoryModal() {
      const container = document.getElementById('sessionHistoryList');
      if (!container) return;

      const finishedSessions = showingSessions.filter(s => s.status === 'finished');

      if (finishedSessions.length === 0) {
        container.innerHTML = `
          <div style="text-align:center; padding:30px 10px; color:#64748b;">
            <div style="font-size:32px; margin-bottom:6px;">🗂️</div>
            <div style="font-size:14px; font-weight:800; color:#334155;">완료된 손님 안내 기록이 아직 없습니다</div>
            <div style="font-size:12px; margin-top:4px;">손님 안내가 끝나고 [안내 완료 및 기록 보관]을 누르면 여기에 안전하게 보관됩니다.</div>
          </div>
        `;
      } else {
        container.innerHTML = finishedSessions.map(s => {
          const matchedProps = properties.filter(p => s.propertyIds && s.propertyIds.includes(p.id));
          return `
            <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:10px; padding:12px 14px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                <span style="font-size:14px; font-weight:800; color:#1e40af;">
                  👤 ${s.date} - <b>${escapeHtml(s.phone)}</b> 손님 (${escapeHtml(s.clientName || '손님')})
                </span>
                <span style="font-size:11.5px; color:#64748b; background:#e2e8f0; padding:2px 7px; border-radius:10px;">
                  매물 ${matchedProps.length}곳
                </span>
              </div>
              ${s.memo ? `<div style="font-size:12px; color:#475569; margin-bottom:8px;">💡 메모: ${escapeHtml(s.memo)}</div>` : ''}
              
              <div style="display:flex; flex-direction:column; gap:6px; margin-top:6px; border-top:1px dashed #cbd5e1; padding-top:6px;">
                ${matchedProps.length === 0 ? `<div style="font-size:12px; color:#94a3b8;">(연결된 매물이 삭제되었거나 없음)</div>` : matchedProps.map(p => {
                  const fb = (s.feedbackMap && s.feedbackMap[p.id]) || '피드백 없음';
                  return `
                    <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:6px; padding:6px 10px; font-size:12px;">
                      <div style="font-weight:800; color:#1e293b;">
                        📍 ${p.dong === OTHER_DONG_KEY ? '[기타]' : escapeHtml(p.dong)} ${escapeHtml(p.jibun)} ${p.bDong && p.bDong !== '0' ? escapeHtml(p.bDong) + ' ' : ''}${p.ho ? escapeHtml(p.ho) : ''} ${p.building ? '('+escapeHtml(p.building)+')' : ''}
                      </div>
                      <div style="color:#2563eb; margin-top:2px;">
                        💬 손님 반응: <span style="color:#334155;">${escapeHtml(fb)}</span>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>

              <div style="display:flex; justify-content:flex-end; gap:6px; margin-top:8px;">
                <button type="button" class="btn-mini-act" style="color:#2563eb; border-color:#93c5fd;" onclick="reopenSession('${s.id}')">🔄 다시 손님 목록으로 살리기</button>
                <button type="button" class="btn-mini-act" style="color:#ef4444; border-color:#fca5a5;" onclick="deleteShowingSession('${s.id}'); openSessionHistoryModal();">삭제</button>
              </div>
            </div>
          `;
        }).join('');
      }

      openModal('sessionHistoryModal');
    }

    function reopenSession(sessionId) {
      const session = showingSessions.find(s => s.id === sessionId);
      if (!session) return;
      session.status = 'active';
      activeSessionId = session.id;
      saveData();
      closeModal('sessionHistoryModal');
      renderApp();
      showToast(`🔄 [${session.phone} 손님]이 다시 활성화되었습니다!`);
    }

    /* 컬러 상단 고정 토글 및 전체 해제 기능 */
    function togglePinColor(propId, specificColor) {
      const p = properties.find(item => item.id === propId);
      if (!p) return;

      const currentColor = p.pinColor || ((p.isPinned || p.needsSettlement) ? 'blue' : '');
      let nextColor = '';

      if (specificColor !== undefined) {
        nextColor = specificColor;
      } else {
        // 순환: 해제 -> blue(1팀) -> green(2팀) -> orange(3팀) -> 해제
        const currentIndex = PIN_CYCLE.indexOf(currentColor);
        const nextIndex = (currentIndex + 1) % PIN_CYCLE.length;
        nextColor = PIN_CYCLE[nextIndex];
      }

      p.pinColor = nextColor;
      p.isPinned = !!nextColor;
      p.needsSettlement = !!nextColor; // 하위 호환성 유지

      saveData();
      renderApp();

      if (nextColor) {
        const teamInfo = PIN_TEAMS[nextColor];
        showToast(`📌 [${p.ho || '해당 물건'}] ${teamInfo ? teamInfo.name : '상단'}에 고정되었습니다!`);
      } else {
        showToast(`✅ [${p.ho || '해당 물건'}] 고정이 해제되었습니다.`);
      }
    }

    // 하위 호환용 toggleSettlementStatus
    function toggleSettlementStatus(propId, targetStatus) {
      if (targetStatus === false) {
        togglePinColor(propId, '');
      } else {
        togglePinColor(propId, 'blue');
      }
    }

    // 모든 상단 고정 일괄 해제
    function clearAllPins() {
      const pinnedList = properties.filter(p => p.pinColor || p.isPinned || p.needsSettlement);
      if (pinnedList.length === 0) {
        showToast('고정된 매물이 없습니다.');
        return;
      }
      if (!confirm(`현재 고정된 매물 ${pinnedList.length}건을 모두 해제하시겠습니까?`)) {
        return;
      }
      properties.forEach(p => {
        p.pinColor = '';
        p.isPinned = false;
        p.needsSettlement = false;
      });
      saveData();
      renderApp();
      showToast('🧹 모든 상단 고정이 해제되었습니다.');
    }

    function focusAndHighlightUnit(propId) {
      const unitEl = document.getElementById(`unitCard_${propId}`);
      if (!unitEl) return;
      unitEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      
      // 불필요한 상세 서랍 펼침 없이, 해당 호수 카드만 차분하고 세련되게 시각적 강조
      unitEl.style.transition = 'transform 0.25s, box-shadow 0.25s, background-color 0.25s';
      unitEl.style.transform = 'scale(1.02)';
      unitEl.style.boxShadow = '0 0 0 3px #818cf8';
      setTimeout(() => {
        unitEl.style.transform = 'none';
        unitEl.style.boxShadow = 'none';
      }, 1200);
    }

    /* Unit Detail Accordion Toggle Function */
    function toggleUnitDetail(propId) {
      const detailEl = document.getElementById(`unitDetail_${propId}`);
      const btnEl = document.getElementById(`toggleBtn_${propId}`);
      const arrowEl = document.getElementById(`toggleArrow_${propId}`);
      if (!detailEl) return;

      const isOpen = detailEl.classList.contains('open');
      if (isOpen) {
        detailEl.classList.remove('open');
        btnEl?.classList.remove('active');
        if (arrowEl) arrowEl.textContent = '▼ 펼치기';
      } else {
        detailEl.classList.add('open');
        btnEl?.classList.add('active');
        if (arrowEl) arrowEl.textContent = '▲ 접기';
      }
    }

    function renderDongPills() {
        const container = document.getElementById('dongPills');
        const configuredDongs = getConfiguredDongs();
        const hiddenCount = properties.filter(p => p.isArchived).length;
        const otherCount = properties.filter(p => !p.isArchived && (p.dong === OTHER_DONG_KEY || !configuredDongs.includes(p.dong))).length;
        
        if (configuredDongs.length === 0 && properties.length === 0) {
          container.innerHTML = `<button class="dong-pill active" onclick="openSettingsModal()" style="background:#eff6ff; color:#1d4ed8; border:1.5px dashed #93c5fd; font-weight:800;">📍 활동 지역(동) 설정 필요 +</button>`;
          return;
        }

        let html = `<button class="dong-pill ${currentDongFilter === 'ALL' ? 'active' : ''}" onclick="setDongFilter('ALL')">전체 동</button>`;
        configuredDongs.forEach(d => {
          html += `<button class="dong-pill ${currentDongFilter === d ? 'active' : ''}" onclick="setDongFilter('${escapeJsStr(d)}')">${escapeHtml(d)}</button>`;
        });
        html += `<button class="dong-pill dong-pill-other ${currentDongFilter === OTHER_DONG_KEY ? 'active' : ''}" onclick="setDongFilter('${OTHER_DONG_KEY}')" title="설정한 활동 지역 외 타지역 매물">🌐 기타${otherCount > 0 ? ` (${otherCount})` : ''}</button>`;
        
        if (configuredDongs.length === 0) {
          html += `<button class="dong-pill" onclick="openSettingsModal()" style="background:#eff6ff; color:#1d4ed8; border:1.5px dashed #93c5fd; font-weight:800;">📍 활동 동 설정 +</button>`;
        }

        // 숨김/보관 필터 칩 (숨긴 매물이 있을 때 또는 선택 중일 때 노출)
        if (hiddenCount > 0 || currentDongFilter === 'ARCHIVED') {
          html += `<button class="dong-pill ${currentDongFilter === 'ARCHIVED' ? 'active' : ''}" style="background:${currentDongFilter === 'ARCHIVED' ? '#1e293b' : '#f1f5f9'}; color:${currentDongFilter === 'ARCHIVED' ? '#fff' : '#475569'}; border-color:${currentDongFilter === 'ARCHIVED' ? '#0f172a' : '#cbd5e1'}; font-weight:800;" onclick="setDongFilter('ARCHIVED')">📦 보관·숨김 (${hiddenCount})</button>`;
        }

        container.innerHTML = html;
      }

    function setDongFilter(d) {
      currentDongFilter = d;
      renderApp();
    }

    /* Modal Handlers */
    function openNewPropertyModal(presetDong, presetJibun, presetBDong, presetBuilding, presetCommonPw) {
      const configuredDongs = getConfiguredDongs();
      if (configuredDongs.length === 0 && presetDong !== OTHER_DONG_KEY) {
        if (confirm('📍 등록된 활동 지역(동)이 없습니다.\n먼저 [설정]에서 활동하시는 동(예: 역삼동, 판교동 등)을 등록하시겠습니까?\n(취소를 누르면 타지역 [기타]로 바로 등록할 수 있습니다)')) {
          openSettingsModal();
          return;
        }
        presetDong = OTHER_DONG_KEY;
      }
      // 신규 등록 시 무료 플랜 100개 한도 검사
      const activeCount = properties.filter(p => !p.isArchived).length;
      if (activeCount >= MAX_FREE_PROPERTIES) {
        openModal('limitModal');
        return;
      }

      document.getElementById('editPropId').value = '';
      document.getElementById('propModalTitle').textContent = '🏡 새 매물 등록';
      document.getElementById('propSubmitBtn').textContent = '새 매물 저장 완료';
      document.getElementById('propModalShowingSection').style.display = 'block';

      const defaultDongFromFilter = (currentDongFilter !== 'ALL' && currentDongFilter !== 'ARCHIVED') ? currentDongFilter : '';
      const initialDong = presetDong || defaultDongFromFilter || configuredDongs[0] || OTHER_DONG_KEY;
      document.getElementById('propForm').reset();
      renderModalDongChips(initialDong);
      document.getElementById('formDong').value = initialDong;
      document.getElementById('formJibun').value = presetJibun || '';
      document.getElementById('formBDong').value = (presetBDong && presetBDong !== '0') ? presetBDong : '';
      document.getElementById('formBuilding').value = presetBuilding || '';
      document.getElementById('formCommonPw').value = presetCommonPw || '';
      document.getElementById('formTenantName').value = '';
      document.getElementById('formTenantPhone').value = '';
      const priceInput = document.getElementById('formOfficialPrice');
      priceInput.value = '';
      priceInput.dataset.savedDate = '';
      priceInput.dataset.origPrice = '0';
      priceInput.dataset.priceType = 'apart';
      priceInput.dataset.autoVerified = '';
      const pickerEl = document.getElementById('modalPriceUnitPicker');
      if (pickerEl) pickerEl.style.display = 'none';
      setFormGuaranteeStatus('lhSh', 'unknown');
      setFormGuaranteeStatus('hug', 'unknown');
      updateOfficialPricePreview();
      document.getElementById('formPropMemo').value = '';
      document.getElementById('formIsBuildingRep').checked = false;
      document.getElementById('formNeedsSettlement').checked = false;
      document.getElementById('formDate').value = '';
      document.getElementById('formTime').value = '';
      document.getElementById('formClientPhone').value = '';
      document.getElementById('formClientName').value = '';
      
      window._forceShowCommonPw = false;
      // 만약 지번/동이 미리 채워져 있다면 공동비번 자동완성 시도
      if (presetJibun && !presetCommonPw) {
        onJibunOrDongChanged();
      }
      updatePasswordFieldsVisibility();
      openModal('propModal');
    }

    function toggleForceShowCommonPw() {
      window._forceShowCommonPw = true;
      updatePasswordFieldsVisibility();
      document.getElementById('formCommonPw').focus();
    }

    function promptEditDongCommonPw(dong, jibun, bDong, currentPw) {
      const dongTitle = (bDong && bDong !== '0') ? `${jibun} (${bDong})` : `${jibun} 건물`;
      const dongLabel = dong === OTHER_DONG_KEY ? '기타' : dong;
      const newPw = prompt(`🔑 [${dongLabel} ${dongTitle}] 공동현관 비밀번호 수정:`, currentPw || '');
      if (newPw === null) return; // 취소됨
      const trimmed = newPw.trim();
      properties.forEach(p => {
        if (p.dong === dong && p.jibun === jibun && ((p.bDong || '0') === bDong)) {
          p.commonPw = trimmed;
        }
      });
      saveData();
      renderApp();
      showToast('🔑 공동현관 비밀번호가 업데이트되었습니다!');
    }

    // 호수 유무 및 기존 건물/동 공동비번 존재 여부에 따라 공동현관 입력칸 자동 숨김/표시
    function updatePasswordFieldsVisibility() {
      const dong = document.getElementById('formDong').value.trim();
      const jibun = document.getElementById('formJibun').value.trim();
      let bDong = document.getElementById('formBDong').value.trim();
      if (!bDong) bDong = '0';
      const ho = document.getElementById('formHo').value.trim();
      const editId = document.getElementById('editPropId').value;

      // 현재 건물/동에 이미 등록된 다른 매물이 있는지 확인
      const existingInDong = properties.filter(p => 
        p.dong === dong && p.jibun === jibun && ((p.bDong || '0') === bDong)
      );
      const existingCommonPw = existingInDong.find(p => p.commonPw && p.commonPw.trim() !== '')?.commonPw || document.getElementById('formCommonPw').value.trim();

      const commonPwGroup = document.getElementById('commonPwGroup');
      const pwRowContainer = document.getElementById('pwRowContainer');
      const noticeBar = document.getElementById('commonPwNoticeBar');
      const noticeVal = document.getElementById('commonPwNoticeVal');
      const doorPwLabel = document.getElementById('doorPwLabel');

      // 호수가 입력되어 있거나(개별 호수 수정/등록), 이미 해당 동에 매물이 있는 상태에서 호수를 추가할 때는
      // 호수별 정보에 굳이 공동현관 비번 입력칸을 중복 노출하지 않음!
      const isUnitMode = (ho !== '') || (editId !== '' && ho !== '') || (existingInDong.length > 0 && !window._forceShowCommonPw);

      if (isUnitMode && !window._forceShowCommonPw) {
        commonPwGroup.style.display = 'none';
        pwRowContainer.style.gridTemplateColumns = '1fr';
        noticeBar.style.display = 'flex';
        noticeVal.textContent = existingCommonPw || '미등록';
        doorPwLabel.textContent = ho ? `🚪 ${ho} 세대 도어락 비번` : '세대 도어락 비번';
      } else {
        commonPwGroup.style.display = 'block';
        pwRowContainer.style.gridTemplateColumns = '1fr 1fr';
        noticeBar.style.display = 'none';
        doorPwLabel.textContent = ho ? '세대 도어락 비번' : '세대 도어락 (호수 있을 때)';
      }
    }

    // 같은 지번 및 동 입력 시 기존 공동현관 비번 및 건물명 자동 완성
    function onJibunOrDongChanged() {
      const dong = document.getElementById('formDong').value.trim();
      const jibun = document.getElementById('formJibun').value.trim();
      let bDong = document.getElementById('formBDong').value.trim();
      if (!bDong) bDong = '0';

      if (jibun) {
        const matched = properties.find(p => 
          p.dong === dong && 
          p.jibun === jibun && 
          ((p.bDong || '0') === bDong)
        );

        if (matched) {
          const commInput = document.getElementById('formCommonPw');
          const bldgInput = document.getElementById('formBuilding');
          const ownerPhoneInput = document.getElementById('formOwnerPhone');
          const ownerNameInput = document.getElementById('formOwnerName');
          const isRepCheckbox = document.getElementById('formIsBuildingRep');

          if (!commInput.value && matched.commonPw) {
            commInput.value = matched.commonPw;
          }
          if (!bldgInput.value && matched.building) {
            bldgInput.value = matched.building;
          }

          // 해당 건물(동/지번)의 대표 임대인 정보 자동완성
          const repProp = properties.find(p => 
            p.dong === dong && 
            p.jibun === jibun && 
            p.isBuildingRep && 
            p.ownerPhone
          );
          if (repProp) {
            if (!ownerPhoneInput.value) {
              ownerPhoneInput.value = repProp.ownerPhone;
              if (isRepCheckbox) isRepCheckbox.checked = true;
            }
            if (!ownerNameInput.value && repProp.ownerName) {
              ownerNameInput.value = repProp.ownerName;
            }
          }
        }
      }
      updatePasswordFieldsVisibility();
    }

    function openEditPropertyModal(propId) {
      const p = properties.find(item => item.id === propId);
      if (!p) return;

      window._forceShowCommonPw = false;
      document.getElementById('editPropId').value = p.id;
      document.getElementById('propModalTitle').textContent = `✏️ 물건지 정보/비번 수정`;
      document.getElementById('propSubmitBtn').textContent = '수정 내용 저장';
      document.getElementById('propModalShowingSection').style.display = 'none'; // 수정 시에는 일정 입력창 숨김

      const editDong = p.dong || getConfiguredDongs()[0] || OTHER_DONG_KEY;
      renderModalDongChips(editDong);
      document.getElementById('formDong').value = editDong;
      document.getElementById('formJibun').value = p.jibun || '';
      document.getElementById('formBDong').value = (p.bDong && p.bDong !== '0') ? p.bDong : '';
      document.getElementById('formHo').value = p.ho || '';
      document.getElementById('formBuilding').value = p.building || '';
      document.getElementById('formCommonPw').value = p.commonPw || '';
      document.getElementById('formDoorPw').value = p.doorPw || '';
      document.getElementById('formOwnerName').value = p.ownerName || '';
      document.getElementById('formOwnerPhone').value = p.ownerPhone || '';
      document.getElementById('formTenantName').value = p.tenantName || '';
      document.getElementById('formTenantPhone').value = p.tenantPhone || '';
      const editPriceInput = document.getElementById('formOfficialPrice');
      const curOfficialPrice = Number(p.officialPrice) || 0;
      editPriceInput.value = (curOfficialPrice > 0) ? String(curOfficialPrice) : '';
      editPriceInput.dataset.savedDate = p.officialPriceDate || '';
      editPriceInput.dataset.origPrice = String(curOfficialPrice);
      editPriceInput.dataset.priceType = p.officialPriceType || 'apart';
      editPriceInput.dataset.autoVerified = '';
      const editPickerEl = document.getElementById('modalPriceUnitPicker');
      if (editPickerEl) editPickerEl.style.display = 'none';
      setFormGuaranteeStatus('lhSh', normalizeGuaranteeStatus(p.lhShStatus, p.lhShOk));
      setFormGuaranteeStatus('hug', normalizeGuaranteeStatus(p.hugStatus, p.hugOk));
      updateOfficialPricePreview();
      document.getElementById('formPropMemo').value = p.propMemo || '';
      document.getElementById('formIsBuildingRep').checked = !!p.isBuildingRep;
      document.getElementById('formNeedsSettlement').checked = (p.isPinned === true || p.needsSettlement === true);

      updatePasswordFieldsVisibility();
      openModal('propModal');
    }

    function renderModalDongChips(selected) {
      const c = document.getElementById('modalDongChips');
      const configuredDongs = getConfiguredDongs();
      const chipsList = [...configuredDongs];
      // 기존에 등록 후 설정에서 삭제된 동 매물을 수정하는 경우 기존 동 칩도 임시 보존
      if (selected && selected !== OTHER_DONG_KEY && !chipsList.includes(selected)) {
        chipsList.push(selected);
      }

      const dongChipsHtml = chipsList.map(d => `
        <button type="button" class="chip ${d === selected ? 'active' : ''}" onclick="selectModalDong('${escapeJsStr(d)}')">${escapeHtml(d)}</button>
      `).join('');

      const otherChipHtml = `
        <button type="button" class="chip chip-other ${selected === OTHER_DONG_KEY ? 'active' : ''}" onclick="selectModalDong('${OTHER_DONG_KEY}')">🌐 기타 (타지역)</button>
      `;

      c.innerHTML = dongChipsHtml + otherChipHtml;
      document.getElementById('formDong').value = selected;
      updateAddressFieldForDong(selected);
    }

    function selectModalDong(d) {
      renderModalDongChips(d);
      onJibunOrDongChanged();
    }

    function onPhoneInput(val) {
      const nameInput = document.getElementById('formClientName');
      if (!nameInput.value || nameInput.value.startsWith('손님 (')) {
        const digits = val.replace(/\D/g, '');
        if (digits.length >= 4) {
          nameInput.value = `손님 (${digits.slice(-4)})`;
        }
      }
    }

    function quickTag(tag) {
      const phone = document.getElementById('formClientPhone').value;
      const digits = phone.replace(/\D/g, '');
      const suffix = digits.length >= 4 ? ` (${digits.slice(-4)})` : '';
      document.getElementById('formClientName').value = `${tag}${suffix}`;
    }

    function savePropertyAndShowing(e) {
      e.preventDefault();
      const editId = document.getElementById('editPropId').value;
      if (!editId) {
        const activeCount = properties.filter(p => !p.isArchived).length;
        if (activeCount >= MAX_FREE_PROPERTIES) {
          closeModal('propModal');
          openModal('limitModal');
          return;
        }
      }
      const dong = document.getElementById('formDong').value.trim();
      const jibun = document.getElementById('formJibun').value.trim();
      let bDong = document.getElementById('formBDong').value.trim();
      if (!bDong) bDong = '0'; // 가상의 0동 (빌라 또는 동 없는 단일 건물)
      const ho = document.getElementById('formHo').value.trim();
      const building = document.getElementById('formBuilding').value.trim();
      const commonPw = document.getElementById('formCommonPw').value.trim();
      const doorPw = document.getElementById('formDoorPw').value.trim();
      const ownerName = document.getElementById('formOwnerName').value.trim();
      const ownerPhone = document.getElementById('formOwnerPhone').value.trim();
      const isBuildingRep = document.getElementById('formIsBuildingRep').checked;
      const tenantName = document.getElementById('formTenantName').value.trim();
      const tenantPhone = document.getElementById('formTenantPhone').value.trim();
      const rawOfficialPrice = parseInt(String(document.getElementById('formOfficialPrice').value || '').replace(/[^0-9]/g, ''), 10);
      if (Number.isFinite(rawOfficialPrice) && rawOfficialPrice >= 10000000) {
        alert('공시가격은 만원 단위로 입력해 주세요.\n(예: 1억 5,000만원 ➜ 15000)');
        document.getElementById('formOfficialPrice').focus();
        return;
      }
      const officialPrice = (Number.isFinite(rawOfficialPrice) && rawOfficialPrice > 0) ? rawOfficialPrice : 0;
      const lhShStatus = normalizeGuaranteeStatus(document.getElementById('formLhShStatus').value, false);
      const hugStatus = normalizeGuaranteeStatus(document.getElementById('formHugStatus').value, false);
      const propMemo = document.getElementById('formPropMemo').value.trim();
      const needsSettlement = document.getElementById('formNeedsSettlement').checked;

      if (editId) {
        // 기존 물건지 수정
        const p = properties.find(item => item.id === editId);
        if (p) {
          p.dong = dong;
          p.jibun = jibun;
          p.bDong = bDong;
          p.ho = ho;
          p.building = building;
          p.commonPw = commonPw;
          p.doorPw = doorPw;
          p.ownerName = ownerName;
          p.ownerPhone = ownerPhone;
          p.isBuildingRep = isBuildingRep;
          p.tenantName = tenantName;
          p.tenantPhone = tenantPhone;
          const prevPrice = Number(p.officialPrice) || 0;
          const priceInputEl = document.getElementById('formOfficialPrice');
          const autoVerified = priceInputEl.dataset.autoVerified === 'true';
          p.officialPrice = officialPrice;
          p.officialPriceType = priceInputEl.dataset.priceType || p.officialPriceType || 'apart';
          if (officialPrice <= 0) {
            p.officialPriceDate = '';
            p.officialPriceType = 'apart';
          } else if (officialPrice !== prevPrice || !p.officialPriceDate || autoVerified) {
            p.officialPriceDate = getTodayString();
          }
          p.lhShStatus = lhShStatus;
          p.hugStatus = hugStatus;
          p.propMemo = propMemo;
          if (needsSettlement && !p.pinColor) {
            p.pinColor = 'blue';
          } else if (!needsSettlement) {
            p.pinColor = '';
          }
          p.isPinned = needsSettlement;
          p.needsSettlement = needsSettlement;

          // 만약 건물 대표번호로 설정되었거나 해제된 경우
          if (isBuildingRep && ownerPhone) {
            // 같은 동+지번의 다른 매물들 중 대표 플래그가 있다면 이 매물만 대표로 유지하고,
            // 다른 호수들의 비어있는 임대인 연락처 자동 동기화
            properties.forEach(other => {
              if (other.id !== p.id && other.dong === dong && other.jibun === jibun) {
                other.isBuildingRep = false;
                if (!other.ownerPhone) {
                  other.ownerPhone = ownerPhone;
                  if (!other.ownerName && ownerName) other.ownerName = ownerName;
                }
              }
            });
          }

          // 만약 공동현관 비번이나 건물명을 수정했다면, 같은 지번+동의 다른 호수들에도 동기화 제안/적용
          if (commonPw || building) {
            properties.forEach(other => {
              if (other.id !== p.id && other.dong === dong && other.jibun === jibun && (other.bDong || '0') === bDong) {
                if (commonPw) other.commonPw = commonPw;
                if (building) other.building = building;
              }
            });
          }
          saveData();
          closeModal('propModal');
          renderApp();
          showToast('✅ 물건지 정보가 성공적으로 수정되었습니다!');
          return;
        }
      }

      // 신규 물건지 등록
      const newProp = {
        id: 'prop-' + Date.now(),
        dong, jibun, bDong, ho, building, commonPw, doorPw, ownerName, ownerPhone, isBuildingRep, tenantName, tenantPhone,
        officialPrice,
        officialPriceDate: officialPrice > 0 ? getTodayString() : '',
        officialPriceType: document.getElementById('formOfficialPrice').dataset.priceType || 'apart',
        lhShStatus, hugStatus, propMemo,
        pinColor: needsSettlement ? 'blue' : '',
        isPinned: needsSettlement,
        needsSettlement
      };
      
      // 신규 등록 시 대표번호 설정 처리
      if (isBuildingRep && ownerPhone) {
        properties.forEach(other => {
          if (other.dong === dong && other.jibun === jibun) {
            other.isBuildingRep = false;
            if (!other.ownerPhone) {
              other.ownerPhone = ownerPhone;
              if (!other.ownerName && ownerName) other.ownerName = ownerName;
            }
          }
        });
      }

      // 같은 지번+동의 다른 호수들이 있으면 공동비번/건물명 자동 동기화
      if (commonPw || building) {
        properties.forEach(other => {
          if (other.dong === dong && other.jibun === jibun && (other.bDong || '0') === bDong) {
            if (commonPw && !other.commonPw) other.commonPw = commonPw;
            if (building && !other.building) other.building = building;
          }
        });
      }
      properties.unshift(newProp); // add to top

      // 손님 연락처나 손님명이 입력된 경우에만 쇼잉 약속 생성
      const sDate = document.getElementById('formDate').value;
      const sTime = document.getElementById('formTime').value;
      const cPhone = document.getElementById('formClientPhone').value.trim();
      let cName = document.getElementById('formClientName').value.trim();

      if (sDate && sTime && (cPhone || cName)) {
        if (!cName) {
          const digits = cPhone.replace(/\D/g, '');
          cName = digits.length >= 4 ? `손님 (${digits.slice(-4)})` : '방문 손님';
        }
        showings.push({
          id: 's-' + Date.now(),
          propertyId: newProp.id,
          date: sDate,
          time: sTime,
          clientPhone: cPhone,
          clientName: cName,
          memo: '',
          feedback: ''
        });
      }

      saveData();
      closeModal('propModal');
      renderApp();
      showToast('✅ 새 주소가 등록되었습니다');
    }

    /* Add Showing to existing property */
    function openAddShowingModal(propId, title) {
      document.getElementById('targetPropId').value = propId;
      document.getElementById('addShowingPropTitle').textContent = `🗓️ ${title} 약속 잡기`;
      document.getElementById('addDate').value = getTodayString();
      document.getElementById('addClientPhone').value = '';
      document.getElementById('addClientName').value = '';
      document.getElementById('addMemo').value = '';
      openModal('addShowingModal');
    }

    function onAddPhoneInput(val) {
      const nameInput = document.getElementById('addClientName');
      if (!nameInput.value || nameInput.value.startsWith('손님 (')) {
        const digits = val.replace(/\D/g, '');
        if (digits.length >= 4) {
          nameInput.value = `손님 (${digits.slice(-4)})`;
        }
      }
    }

    function quickAddTag(tag) {
      const phone = document.getElementById('addClientPhone').value;
      const digits = phone.replace(/\D/g, '');
      const suffix = digits.length >= 4 ? ` (${digits.slice(-4)})` : '';
      document.getElementById('addClientName').value = `${tag}${suffix}`;
    }

    function saveNewShowingToProp(e) {
      e.preventDefault();
      const propId = document.getElementById('targetPropId').value;
      const date = document.getElementById('addDate').value;
      const time = document.getElementById('addTime').value;
      const clientPhone = document.getElementById('addClientPhone').value.trim();
      let clientName = document.getElementById('addClientName').value.trim();
      const memo = document.getElementById('addMemo').value.trim();

      if (!clientName) {
        const digits = clientPhone.replace(/\D/g, '');
        clientName = digits.length >= 4 ? `손님 (${digits.slice(-4)})` : '방문 손님';
      }

      showings.push({
        id: 's-' + Date.now(),
        propertyId: propId,
        date, time, clientPhone, clientName, memo, feedback: ''
      });

      saveData();
      closeModal('addShowingModal');
      renderApp();
      showToast('✅ 약속이 등록되었습니다');
    }

    /* Feedback Modal */
    function openFeedbackModal(showingId) {
      const s = showings.find(item => item.id === showingId);
      if (!s) return;
      document.getElementById('feedbackShowingId').value = showingId;
      document.getElementById('feedbackText').value = s.feedback || '';
      openModal('feedbackModal');
    }

    function saveFeedback() {
      const id = document.getElementById('feedbackShowingId').value;
      const text = document.getElementById('feedbackText').value.trim();
      const s = showings.find(item => item.id === id);
      if (s) {
        s.feedback = text;
        saveData();
        closeModal('feedbackModal');
        renderApp();
        showToast('📝 반응 메모가 저장되었습니다');
      }
    }

    function deleteShowing(id) {
      if (!confirm('이 일정을 삭제하시겠습니까?')) return;
      showings = showings.filter(s => s.id !== id);
      saveData();
      renderApp();
      showToast('삭제되었습니다');
    }

    
    function openOrganizeModal(propId) {
      const p = properties.find(item => item.id === propId);
      if (!p) return;
      document.getElementById('targetOrganizePropId').value = propId;
      const dongPrefix = p.dong === OTHER_DONG_KEY ? '[기타] ' : `${p.dong} `;
      document.getElementById('targetOrganizePropName').textContent = `${dongPrefix}${p.jibun} ${p.ho ? p.ho + ' ' : ''}(${p.building || '건물명 미입력'})`;
      openModal('organizeModal');
    }

    function archiveCurrentProperty() {
      const id = document.getElementById('targetOrganizePropId').value;
      const p = properties.find(item => item.id === id);
      if (!p) return;

      p.isArchived = true;
      p.archivedAt = getTodayString();
      saveData();
      closeModal('organizeModal');
      renderApp();
      showToast('📦 매물이 안전하게 보관되었습니다! 언제든 다시 살릴 수 있습니다.');
    }

    function restoreProperty(id) {
      const p = properties.find(item => item.id === id);
      if (!p) return;

      p.isArchived = false;
      saveData();

      // 만약 더 이상 보관된 매물이 없으면 기본 '전체 동' 필터로 자동 전환
      const remainArchived = properties.filter(item => item.isArchived).length;
      if (remainArchived === 0) {
        currentDongFilter = 'ALL';
      }

      renderApp();
      showToast('🎉 매물이 메인 목록으로 다시 복원되었습니다!');
    }

    function permanentlyDeleteCurrentProperty() {
      const id = document.getElementById('targetOrganizePropId').value;
      if (!confirm('경고: 정말로 이 매물과 관련된 모든 비밀번호, 약속 기록을 영구히 삭제하시겠습니까?\n(삭제 후에는 절대 복원할 수 없습니다!)')) {
        return;
      }

      properties = properties.filter(p => p.id !== id);
      showings = showings.filter(s => s.propertyId !== id);
      saveData();
      closeModal('organizeModal');
      renderApp();
      showToast('매물이 영구히 삭제되었습니다.');
    }

    function deleteProperty(id) {
      openOrganizeModal(id);
    }



    /* Settings */
    function openTeamPreviewModal() {
      openModal('teamPreviewModal');
    }

    function openSettingsModal() {
      renderSettingsDongs();
      const dist = document.getElementById('baseDistrict');
      if (dist) dist.value = settings.baseDistrict || '';
      openModal('settingsModal');
    }

    function renderSettingsDongs() {
      const c = document.getElementById('settingsDongChips');
      if (!c) return;
      if (!settings.dongs || settings.dongs.length === 0) {
        c.innerHTML = '<span style="font-size:12.5px; color:#94a3b8; font-style:italic;">등록된 동이 없습니다. 아래에서 동 이름을 추가해 주세요.</span>';
        return;
      }
      c.innerHTML = settings.dongs.map(d => `
        <span class="chip" style="display:inline-flex; align-items:center; gap:5px;">
          ${d} <span onclick="removeDong('${d}')" style="color:red; cursor:pointer;">✕</span>
        </span>
      `).join('');
    }

    function addDong() {
      const v = document.getElementById('newDongText').value.trim();
      if (!v) return;
      if (v === OTHER_DONG_KEY) {
        showToast('🌐 [기타] 지역은 기본으로 제공됩니다.');
        document.getElementById('newDongText').value = '';
        return;
      }
      if (!settings.dongs.includes(v)) {
        settings.dongs.push(v);
        saveData();
        renderSettingsDongs();
        renderDongPills();
        document.getElementById('newDongText').value = '';
      }
    }

    function removeDong(d) {
      settings.dongs = settings.dongs.filter(item => item !== d);
      saveData();
      renderSettingsDongs();
      renderDongPills();
    }

    
    function checkInitialPinBanner() {
      const isInitial = (!settings.pin || settings.pin === '0000');
      const lockHint = document.getElementById('lockInitialPinHint');
      if (lockHint) {
        lockHint.style.display = isInitial ? 'inline-flex' : 'none';
      }
      const banner = document.getElementById('initialPinBanner');
      if (!banner) return;
      banner.style.display = isInitial ? 'flex' : 'none';
      if (isInitial) {
        document.body.classList.remove('no-banner');
      } else {
        document.body.classList.add('no-banner');
      }
    }

    function updatePin() {
      const p1 = document.getElementById('newPinInput').value.trim();
      const p2 = document.getElementById('confirmPinInput').value.trim();

      if (!/^\d{4}$/.test(p1)) {
        return alert('새 암호는 숫자 4자리여야 합니다.');
      }
      if (p1 !== p2) {
        return alert('입력하신 두 암호가 일치하지 않습니다.\n다시 확인해 주세요.');
      }
      if (p1 === '0000') {
        if (!confirm('초기 암호인 0000으로 설정하시겠습니까?')) return;
      } else {
        if (!confirm('새 비밀번호 [' + p1 + '] 로 변경하시겠습니까?\n(분실 시 복구가 어려우니 꼭 기억해 주세요!)')) {
          return;
        }
      }

      settings.pin = p1;
      saveData();
      document.getElementById('newPinInput').value = '';
      document.getElementById('confirmPinInput').value = '';
      checkInitialPinBanner();
      showToast('🎉 암호가 안전하게 변경되었습니다');
    }

    function exportData() {
      const blob = new Blob([JSON.stringify({settings, properties, showings}, null, 2)], {type:'application/json'});
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `쇼잉수첩_백업_${getTodayString()}.json`; a.click();
    }

    function importData(e) {
      const file = e.target.files[0]; if (!file) return;
      const r = new FileReader();
      r.onload = (evt) => {
        try {
          const d = JSON.parse(evt.target.result);
          if (d.properties) {
            settings = d.settings || settings;
            properties = d.properties;
            showings = d.showings || [];
            saveData();
            renderApp();
            showToast('데이터가 복원되었습니다');
          }
        } catch(err){ alert('파일 형식 오류'); }
      };
      r.readAsText(file);
    }

    /* PIN Functions */
    
    /* PC 키보드 숫자 입력 지원 (숫자 0-9, Backspace, Enter, Esc) */
    window.addEventListener('keydown', (e) => {
      const lock = document.getElementById('lockScreen');
      if (!lock || lock.style.display === 'none') return;

      // 모달이 열려있지 않을 때만 키패드 입력 처리
      if (e.key >= '0' && e.key <= '9') {
        pressPin(e.key);
      } else if (e.key === 'Backspace') {
        backspacePin();
      } else if (e.key === 'Escape') {
        clearPin();
      }
    });

    function pressPin(n) {
      if (typeof n !== 'string') n = String(n);
      if (enteredPin.length < 4) {
        enteredPin += n;
        updateDots();
        if (enteredPin.length === 4) {
          setTimeout(verifyPin, 80);
        }
      }
    }
    function clearPin() { enteredPin = ''; updateDots(); }
    function backspacePin() { enteredPin = enteredPin.slice(0, -1); updateDots(); }
    function updateDots() {
      for (let i = 0; i < 4; i++) {
        const dot = document.getElementById('dot' + i);
        if (i < enteredPin.length) dot.classList.add('filled');
        else dot.classList.remove('filled');
      }
    }
    function verifyPin() {
      if (enteredPin === settings.pin) {
        const lock = document.getElementById('lockScreen');
        if (lock) lock.style.display = 'none';
        sessionStorage.setItem('unlocked', 'true');
        checkInitialPinBanner();
        clearPin();
      } else {
        showToast('비밀번호가 일치하지 않습니다.');
        clearPin();
      }
    }

    
    function exitOrCloseApp() {
      // 안드로이드 앱이면 앱 완전 종료
      if (window.AndroidBridge && window.AndroidBridge.exitApp) {
        window.AndroidBridge.exitApp();
      } else {
        // 웹 브라우저면 탭 닫기 시도 또는 종료 안내
        window.close();
        document.body.innerHTML = '<div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100vh; background:#0f172a; color:white; font-family:sans-serif; text-align:center; padding:20px;">' +
          '<div style="font-size:48px; margin-bottom:16px;">👋</div>' +
          '<h2 style="font-size:20px; margin-bottom:8px;">안전하게 로그아웃되었습니다</h2>' +
          '<p style="font-size:14px; color:#94a3b8;">브라우저 창(탭)을 닫아주세요.</p>' +
          '</div>';
      }
    }

    function lockApp() {
      if (!confirm('중개노트를 종료(로그아웃)하시겠습니까?')) return;
      sessionStorage.removeItem('unlocked');
      clearPin();

      // 안드로이드 앱에서는 즉시 종료 실행
      if (window.AndroidBridge && window.AndroidBridge.exitApp) {
        window.AndroidBridge.exitApp();
        return;
      }

      // PC 웹 브라우저 환경에서는 잠금 화면 대신 '안전하게 로그아웃되었습니다 (창 닫기)' 화면 제공
      exitOrCloseApp();
    }

    /* Helpers & Android Back-Key Handling */
    window.addEventListener('popstate', (e) => {
      // 1. 열려 있는 모달이 있으면 모달부터 닫기
      const openModals = document.querySelectorAll('.modal-overlay.open');
      if (openModals.length > 0) {
        openModals.forEach(m => m.classList.remove('open'));
        return;
      }

      // 2. 모달이 없고 history state에 sessionId 정보가 있다면 해당 세션 상태 복원
      if (e.state && e.state.sessionId !== undefined) {
        setActiveSession(e.state.sessionId, false);
      } else {
        // history state가 없는 초기 진입 상태로 뒤로 온 경우
        if (activeSessionId !== null) {
          setActiveSession(null, false);
        }
      }
    });

    function openModal(id) {
      history.pushState({ modalId: id }, '');
      document.getElementById(id).classList.add('open');
    }

    function closeModal(id) {
      document.getElementById(id).classList.remove('open');
      if (history.state && history.state.modalId) {
        history.back();
      }
    }

    function showToast(msg) {
      const t = document.getElementById('toast');
      if (!t) return;
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(window.__toastTimer);
      const duration = String(msg || '').startsWith('⚠️') ? 3800 : 2200;
      window.__toastTimer = setTimeout(() => t.classList.remove('show'), duration);
    }
    function getTodayString() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    }
    function formatDateLabel(dStr) {
      const today = getTodayString();
      if (dStr === today) return '오늘';
      const parts = dStr.split('-');
      return `${parseInt(parts[1])}/${parseInt(parts[2])}`;
    }
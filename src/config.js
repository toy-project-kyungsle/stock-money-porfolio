// ─────────────────────────────────────────────────────────────
//  여기만 고치면 됩니다 — 각 건물(1~5)에 연결할 웹사이트
//  name: 건물 간판·버튼에 나오는 이름 (짧을수록 예뻐요)
//  desc: 아래 카드의 한 줄 설명 (고르기 창을 닫았을 때나 "준비 중"일 때 떠요)
//  url : 도착하면 카드 없이 바로 열리는 주소. 비어 있으면 "준비 중" 도장이 찍혀요.
//  choices: 여러 사이트 중에 고르게 하려면 url 대신 이걸 쓰세요.
//           도착하면 가운데에 작은 창이 떠요.
// ─────────────────────────────────────────────────────────────
export const SITES = {
  1: {
    name: '월부 학교',
    desc: '당신이 부자가 되는 곳, 월급쟁이부자들',
    url: 'https://weolbu.com/',
  },
  2: {
    name: '시세 복덕방',
    desc: '실거래가 · 시세 · 빅데이터, 창구를 골라요',
    title: '어느 창구로 갈까요?',
    choices: [
      { name: '호갱노노', desc: '실거래가부터 집 구하기까지', url: 'https://hogangnono.com/' },
      { name: '네이버 부동산', desc: '매물 · 시세 · 단지 정보를 한눈에', url: 'https://land.naver.com/' },
      { name: '아실', desc: '아파트 실거래가 · 분양 · 입주물량', url: 'https://asil.kr/' },
      { name: '부동산지인', desc: '빅데이터로 보는 아파트 · 지역 분석', url: 'https://aptgin.com/' },
    ],
  },
  3: {
    name: '홍부네 집',
    desc: '홍부가 기가막혀 · 임장 메모 지도',
    url: 'https://luciferhong.github.io/luciferhong/hongbu.html',
  },
  4: {
    name: '경희대 도서관',
    desc: '경희대학교 전자책도서관',
    url: 'https://khu.bookcube.biz/FxLibrary/index/',
  },
  5: {
    name: '사이드 프로젝트',
    desc: '직접 만든 서재 · 보고서, 하나를 골라요',
    title: '어느 프로젝트로 갈까요?',
    choices: [
      { name: '월부 서재', desc: '월부 아티클 서재 · 비밀번호로 열려요', url: 'https://toy-project-kyungsle.github.io/weolbu-reader/' },
      { name: '노트 서재', desc: '나만의 노트 서재 · 비밀번호로 열려요', url: 'https://toy-project-kyungsle.github.io/notes-reader/' },
      { name: '아파트 수익률 보고서', desc: '단지 하나를 고르면 수익률 보고서 틀을 채워 줘요', url: 'https://toy-project-kyungsle.github.io/analyze-house-price/' },
    ],
  },
};

// true: 새 탭으로 열고, 지도에서는 차가 건물에 들어갔다가 돌아오면 다시 나와요.
// false: 같은 탭에서 열어요 (문으로 들어가는 연출 뒤에 이동, 뒤로가기로 돌아와요).
export const OPEN_IN_NEW_TAB = true;

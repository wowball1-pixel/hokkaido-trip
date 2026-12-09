/* 공개해도 되는 설정만 둔다. 비밀값(클라이언트 보안 비밀, 토큰)은 넣지 않는다. */
window.APP_CFG = {
  clientId: '706435939356-e8fp98bmaqtg5ldt8rrn80fs7phn73v9.apps.googleusercontent.com',                       // Google OAuth 클라이언트 ID(웹). 예: 1234-abc.apps.googleusercontent.com
  rootFolder: '2026-2027 북해도 여행', // Drive 여행 폴더 이름
  curFolder: '00_현행',               // 그 안의 현행 폴더
  tripFile: 'trip-data.json',
  eventsFile: 'events.json',
  photosFolder: 'photos',
  sheetName: '북해도_공유기록',        // 지출·체크를 쌓는 구글 시트
  scopes: [
    'https://www.googleapis.com/auth/drive.readonly',
    'https://www.googleapis.com/auth/spreadsheets'
  ]
};

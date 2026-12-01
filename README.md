# OGEUM NEST

학교 알림장(부서별 일정) + 기자재 수리신청 웹앱입니다.

현재 프로젝트는 다음 구조로 동작합니다.
- 프론트엔드: React + Vite
- 백엔드 API: Express (`server.ts`, 로컬) / Vercel Function (`api/[...route].ts`, 배포)
- 데이터베이스/파일: Supabase (Postgres + Storage)
- 관리자 인증: Supabase Auth (Authentication > Users)
- 배포 대상: Vercel

## 1. Supabase 준비

1. Supabase 프로젝트를 생성합니다.
2. SQL Editor에서 `supabase/schema.sql` 파일 내용을 실행합니다.
3. Storage 버킷 `attachments`가 생성되었는지 확인합니다.
4. `Project Settings > API Keys`에서 **신규 API 키**를 확인합니다. (레거시 `anon` / `service_role` 키는 사용하지 않습니다.)
   - `Project URL` → `SUPABASE_URL`
   - `Publishable key` (`sb_publishable_...`) → `SUPABASE_PUBLISHABLE_KEY`
   - `Secret key` (`sb_secret_...`) → `SUPABASE_SECRET_KEY`

### 관리자 계정 만들기

관리자 ID/비밀번호는 환경변수가 아니라 Supabase Auth 사용자로 관리합니다.

1. `Authentication > Users > Add user > Create new user`
2. 이메일 / 비밀번호 입력, **Auto Confirm User** 체크 후 생성
3. 앱의 관리자 화면에서 해당 이메일/비밀번호로 로그인

> ⚠️ 보안: `Authentication > Sign In / Providers`에서 **Allow new users to sign up** 을 꺼 주세요.
> Auth에 등록된 사용자는 모두 관리자로 인정되므로, 회원가입이 열려 있으면 누구나 관리자 계정을 만들 수 있습니다.

### Supabase 대시보드 데이터 관리 권한

SQL 실행, 데이터 조회/수정/삭제, CSV 다운로드는 Supabase 대시보드에서 합니다.

- 해당 관리자를 Supabase **Organization 멤버**(`Owner` 또는 `Administrator`)로 초대합니다. (`Organization Settings > Team > Invite`)
- `SQL Editor`: SQL 직접 실행
- `Table Editor`: 행 조회/수정/삭제, 우측 상단 `Export > Export to CSV`로 다운로드 (SQL Editor 결과도 `Export > CSV` 가능)
- 대시보드 권한은 postgres 역할로 동작하므로 RLS와 관계없이 모든 데이터에 접근할 수 있습니다.

## 2. 환경변수 설정

`.env.local` 파일을 만들고 아래를 설정하세요.

```env
SUPABASE_URL="https://YOUR_PROJECT_ID.supabase.co"
SUPABASE_PUBLISHABLE_KEY="sb_publishable_..."
SUPABASE_SECRET_KEY="sb_secret_..."
SUPABASE_STORAGE_BUCKET="attachments"
```

- `SUPABASE_SECRET_KEY`는 서버 전용입니다. 클라이언트 코드나 `VITE_` 변수로 노출하지 마세요.
- 기존 `ADMIN_ID`, `ADMIN_PASSWORD`, `ADMIN_TOKEN_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`는 더 이상 사용하지 않습니다.

## 3. 로컬 실행

```bash
npm install
npm run dev
```

기본 실행 주소: `http://localhost:3000`

## 4. Vercel 배포

1. Vercel에 Git 저장소를 연결합니다.
2. 프로젝트 환경변수에 아래 값을 등록합니다.
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SECRET_KEY`
   - `SUPABASE_STORAGE_BUCKET` (선택, 기본 `attachments`)
3. 기존 `ADMIN_ID`, `ADMIN_PASSWORD`, `ADMIN_TOKEN_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` 환경변수는 삭제합니다.
4. 배포하면 정적 프론트는 `dist`로, API는 `api/[...route].ts`를 통해 동작합니다.

## 5. 현재 구현 범위

- 알림장 내용 저장/수정/조회: Supabase `schedules`
- 기자재 수리신청 저장/수정/완료처리/조회: Supabase `repairs`
- 부서 코드/이름 관리: Supabase `departments`
- 첨부파일 업로드: Supabase Storage `attachments`
- 관리자 로그인: Supabase Auth (이메일/비밀번호)
- 가정통신문 완료처리와 완료 취소: 웹 관리자 화면에서 숫자 3자리 암호를 먼저 설정하며, 웹과 데스크톱에서 매번 입력합니다. 암호를 설정하지 않으면 처리할 수 없습니다.

숫자 3자리 암호는 추측하기 쉬우므로 실수 방지용입니다. 강력한 접근 통제 수단으로 사용하지 마세요.

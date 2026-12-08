import Link from "next/link";

const STEPS: [string, string, string][] = [
  ["1. 매장 기준 넣기", "설정·알림에서 일 매출 목표, 배달앱 수수료율, 좌표와 근태 반경을 저장합니다. 좌표는 매장 출입구에서 「현재 위치 입력」으로 넣습니다.", "/tablehub/settings"],
  ["2. 매출 파일 올리기", "포스·카드매출·배달앱 관리화면에서 내려받은 엑셀을 매입·매출의 「파일 가져오기」에 올립니다. 처음 한 번만 열을 확인하면 양식이 저장되어 다음부터 자동으로 인식합니다. 같은 파일을 다시 올려도 중복은 걸러집니다.", "/tablehub/ledger"],
  ["3. 매입은 사진으로", "거래명세서나 영수증을 찍어 올리면 거래처·품목·금액을 읽어 채웁니다. 확인 후 저장하면 식자재 재고와 단가가 함께 바뀝니다.", "/tablehub/ledger"],
  ["4. 고정비와 직원 등록", "손익·고정비에 임대료 등 월 고정비를, 직원·급여에 직원과 시급을 넣으면 손익표에 인건비와 고정비가 반영됩니다.", "/tablehub/pnl"],
  ["5. 레시피 등록", "식자재·원가에서 주요 메뉴의 재료와 1인분 사용량을 넣으면 메뉴 원가율, 이론 재고, 발주 제안이 계산됩니다. 원가율이 높은 메뉴부터 넣는 것을 권합니다.", "/tablehub/inventory"],
  ["6. 출근 QR 고정", "매장 카운터 기기에 「매장용 출근 QR 화면」을 띄워 둡니다. 직원은 휴대폰으로 QR을 찍고 출근·퇴근을 누릅니다.", "/tablehub/attendance"],
  ["7. 예약 알림 붙여넣기", "캐치테이블·네이버 예약 알림 문구를 예약·고객의 「알림 붙여넣기」에 그대로 넣으면 예약이 등록됩니다. 노쇼 이력이 있는 번호는 바로 표시됩니다.", "/tablehub/reservations"],
  ["8. 반복 루틴 만들기", "업무 체크리스트의 「반복 루틴 관리」에서 오픈·마감 루틴을 요일별로 등록합니다. 사진 필수 항목은 사진 없이 완료되지 않습니다.", "/tablehub/checklist"],
];

export default function Guide() {
  return (
    <>
      <div className="th-head"><div><div className="th-eyebrow">GETTING STARTED</div><h1>이용 가이드</h1><p className="th-lead">처음 한 번만 아래 순서대로 맞추면, 이후에는 파일을 올리는 것만으로 숫자가 쌓입니다.</p></div></div>
      <div className="th-grid c2">
        {STEPS.map(([t, d, href]) => (
          <div className="th-card" key={t}><h2>{t}</h2><p className="th-muted" style={{ margin: "8px 0 12px" }}>{d}</p><Link className="th-btn sm" href={href}>바로 가기</Link></div>
        ))}
      </div>
      <div className="th-card">
        <h2>알아 둘 점</h2>
        <ul className="th-muted" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
          <li>배달앱·예약 채널은 공식 연동 승인 전이라 실시간 자동 수집이 아닙니다. 하루 한 번 파일을 올리는 방식입니다.</li>
          <li>영업이익은 등록된 매출·매입·인건비·고정비 기준의 추정치이며 세금은 빠져 있습니다.</li>
          <li>급여와 주휴수당은 참고 계산입니다. 지급 전에 노무 기준을 확인해 주세요.</li>
          <li>직원·급여 메뉴와 설정 변경은 대표 계정에서만 됩니다. 로그인하지 않으면 예시 데이터로 보는 체험 모드입니다.</li>
        </ul>
      </div>
    </>
  );
}

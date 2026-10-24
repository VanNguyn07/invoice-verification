import { useHistory } from '../hooks/useInvoices';
import { PageHeading, Loading, Alert, Empty } from '../components/ui';
import HistoryList from '../components/HistoryList';
export default function History() {
  const { data, loading, error } = useHistory();
  return (
    <>
      <PageHeading
        eyebrow="NHẬT KÝ XỬ LÝ"
        title="Mỗi thao tác đều có dấu vết"
        description="Theo dõi 200 hoạt động gần nhất: ai thực hiện, thời điểm, phiên bản dữ liệu và lý do quyết định."
      />
      <Alert>{error}</Alert>
      {loading ? (
        <Loading />
      ) : data?.items.length ? (
        <div className="panel">
          <HistoryList items={data.items} links />
        </div>
      ) : (
        <Empty title="Chưa có hoạt động">
          Lịch sử sẽ xuất hiện khi bạn tiếp nhận và xử lý tài liệu.
        </Empty>
      )}
    </>
  );
}

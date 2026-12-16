import { describe, expect, it } from "vitest";
import {
  PORTAL_INBOX_CATEGORIES,
  classifyResponseButtonTone,
  countInboxCategories,
  filterInboxMessages,
  formatInboxParagraphs,
  getInboxCategoryMeta,
  isMessageActionable,
  sortInboxMessages,
  type PortalInboxMessage,
  type PortalInboxResponse,
} from "../portalInbox";

function makeMessage(
  overrides: Partial<PortalInboxMessage> & { id: number }
): PortalInboxMessage {
  return {
    id: overrides.id,
    uid: overrides.uid ?? overrides.id,
    title: overrides.title ?? "Thông báo chung",
    sender: overrides.sender,
    subtitle: overrides.subtitle ?? "",
    body: overrides.body ?? "Nội dung mẫu từ Hộp thư FM27.",
    date: overrides.date ?? "2026-11-08",
    ageText: overrides.ageText ?? "Vừa xong",
    timeSent: overrides.timeSent ?? "10:00",
    isRead: overrides.isRead ?? false,
    isPriority: overrides.isPriority ?? false,
    isImportant: overrides.isImportant ?? false,
    canRespond: overrides.canRespond ?? false,
    hasResponded: overrides.hasResponded ?? false,
    taskTitle: overrides.taskTitle ?? "",
    deadlineText: overrides.deadlineText ?? "",
    tags: overrides.tags ?? "",
    category: overrides.category ?? "general",
    buttons: overrides.buttons ?? [],
  };
}

const SAMPLE_MESSAGES: PortalInboxMessage[] = [
  makeMessage({
    id: 1,
    title: "Xử lý chấn thương của Bukayo Saka",
    subtitle: "Cần quyết định điều trị trước trận đấu cuối tuần",
    body: "Bác sĩ CLB cho biết Saka bị căng cơ gân kheo. Bạn có thể cho tiêm giảm đau hoặc gửi đến chuyên gia.",
    isRead: false,
    isPriority: true,
    canRespond: true,
    category: "must_respond",
    deadlineText: "Hạn: 09/11/2026",
    buttons: [
      {
        index: 0,
        title: "Để bác sĩ CLB điều trị",
        subtitle: "Nghỉ 2 tuần",
        enabled: true,
        responseId: 10,
        responseValue: 1,
      },
      {
        index: 1,
        title: "Tiêm giảm đau để ra sân",
        subtitle: "Rủi ro tái phát",
        enabled: true,
        responseId: 10,
        responseValue: 2,
      },
    ],
  }),
  makeMessage({
    id: 2,
    title: "Đề nghị chuyển nhượng từ Real Madrid",
    subtitle: "£85M cho William Saliba",
    body: "Real Madrid gửi lời đề nghị chính thức cho trung vệ đội một.",
    isRead: false,
    isPriority: false,
    canRespond: false,
    category: "transfer",
    tags: "Transfer, Bid",
  }),
  makeMessage({
    id: 3,
    title: "Báo cáo y tế sau trận: Martin Ødegaard",
    body: "Chấn thương nhẹ ở cổ chân, dự kiến trở lại tập sau 3 ngày.",
    isRead: true,
    category: "injury",
  }),
  makeMessage({
    id: 4,
    title: "Báo cáo trinh sát: Estêvão Willian",
    subtitle: "Wonderkid tiềm năng 5 sao",
    body: "Đội ngũ Scout đề xuất theo dõi sát cầu thủ cánh phải từ Brazil.",
    isRead: false,
    category: "scout",
    tags: "Scout, Shortlist",
  }),
  makeMessage({
    id: 5,
    title: "Yêu cầu gia hạn hợp đồng của Declan Rice",
    body: "Người đại diện muốn đàm phán tăng lương và thưởng danh hiệu.",
    isRead: true,
    category: "contract",
  }),
  makeMessage({
    id: 6,
    title: "Họp báo trước trận Derby Bắc London",
    body: "Phóng viên đặt câu hỏi về phong độ hàng công.",
    isRead: true,
    category: "media",
  }),
  makeMessage({
    id: 7,
    title: "Đề nghị chuyển nhượng đã xử lý",
    body: "Bạn đã từ chối lời đề nghị trước đó.",
    isRead: true,
    isPriority: true,
    canRespond: true,
    hasResponded: true,
    category: "transfer",
  }),
  makeMessage({
    id: 8,
    title: "Lịch tập luyện tuần tới",
    body: "Trợ lý đã sắp xếp lịch tập chuẩn bị trận cúp.",
    isRead: true,
    category: "general",
  }),
];

describe("portalInbox utilities", () => {
  it("detects actionable messages and excludes already responded items", () => {
    expect(isMessageActionable(SAMPLE_MESSAGES[0])).toBe(true);
    expect(isMessageActionable(SAMPLE_MESSAGES[1])).toBe(false);
    // Already responded even though isPriority/canRespond flags remain set
    expect(isMessageActionable(SAMPLE_MESSAGES[6])).toBe(false);

    const buttonOnlyMsg = makeMessage({
      id: 99,
      category: "transfer",
      canRespond: false,
      isPriority: false,
      buttons: [
        {
          index: 0,
          title: "Accept Offer",
          enabled: true,
          responseId: 1,
          responseValue: 1,
        },
      ],
    });
    expect(isMessageActionable(buttonOnlyMsg)).toBe(true);

    // Non-priority message with canRespond=true and no native buttons (e.g. U21 availability / target update)
    // must NOT be treated as urgent actionable or inflate must_respond!
    const passiveCanRespondMsg = makeMessage({
      id: 100,
      sender: "Adam Lawrence",
      subtitle: "Man Utd",
      title: "Make players available for U21s",
      category: "general",
      canRespond: true,
      isPriority: false,
      hasResponded: false,
      buttons: [],
    });
    expect(isMessageActionable(passiveCanRespondMsg)).toBe(false);

    const countsWithPassive = countInboxCategories([
      ...SAMPLE_MESSAGES,
      passiveCanRespondMsg,
    ]);
    expect(countsWithPassive.must_respond).toBe(1);
    expect(
      filterInboxMessages([...SAMPLE_MESSAGES, passiveCanRespondMsg], {
        category: "must_respond",
      }).map((m) => m.id)
    ).toEqual([1]);
    expect(
      filterInboxMessages([passiveCanRespondMsg], { query: "adam lawrence" }).map(
        (m) => m.id
      )
    ).toEqual([100]);

    // PortalInboxResponse supports optional agendaTaskCount
    const sampleResponse: PortalInboxResponse = {
      ok: true,
      unreadCount: 3,
      agendaTaskCount: 2,
      totalReturned: 1,
      messages: [passiveCanRespondMsg],
    };
    expect(sampleResponse.agendaTaskCount).toBe(2);
    expect(sampleResponse.messages[0].sender).toBe("Adam Lawrence");
  });

  it("filters messages by category, mustRespondOnly, unreadOnly, and accent-insensitive Vietnamese search", () => {
    expect(filterInboxMessages(SAMPLE_MESSAGES)).toHaveLength(
      SAMPLE_MESSAGES.length
    );

    expect(
      filterInboxMessages(SAMPLE_MESSAGES, { category: "transfer" }).map(
        (m) => m.id
      )
    ).toEqual([2, 7]);

    expect(
      filterInboxMessages(SAMPLE_MESSAGES, { category: "injury" }).map(
        (m) => m.id
      )
    ).toEqual([3]);

    expect(
      filterInboxMessages(SAMPLE_MESSAGES, { category: "scout" }).map(
        (m) => m.id
      )
    ).toEqual([4]);

    expect(
      filterInboxMessages(SAMPLE_MESSAGES, { category: "contract" }).map(
        (m) => m.id
      )
    ).toEqual([5]);

    expect(
      filterInboxMessages(SAMPLE_MESSAGES, { category: "media" }).map(
        (m) => m.id
      )
    ).toEqual([6]);

    expect(
      filterInboxMessages(SAMPLE_MESSAGES, { mustRespondOnly: true }).map(
        (m) => m.id
      )
    ).toEqual([1]);

    expect(
      filterInboxMessages(SAMPLE_MESSAGES, { unreadOnly: true }).map(
        (m) => m.id
      )
    ).toEqual([1, 2, 4]);

    // Accent-insensitive Vietnamese + European character search
    expect(
      filterInboxMessages(SAMPLE_MESSAGES, { query: "chan thuong odegaard" }).map(
        (m) => m.id
      )
    ).toEqual([3]);

    expect(
      filterInboxMessages(SAMPLE_MESSAGES, { query: "estevao scout" }).map(
        (m) => m.id
      )
    ).toEqual([4]);

    // Matches text inside native FM27 response button labels too
    expect(
      filterInboxMessages(SAMPLE_MESSAGES, { query: "tiem giam dau" }).map(
        (m) => m.id
      )
    ).toEqual([1]);

    // Combined filter: category + query
    expect(
      filterInboxMessages(SAMPLE_MESSAGES, {
        category: "transfer",
        query: "real madrid",
      }).map((m) => m.id)
    ).toEqual([2]);
  });

  it("counts all inbox categories accurately and stays in sync with filterInboxMessages", () => {
    const emptyCounts = countInboxCategories([]);
    for (const cat of PORTAL_INBOX_CATEGORIES) {
      expect(emptyCounts[cat]).toBe(0);
    }

    const counts = countInboxCategories(SAMPLE_MESSAGES);
    expect(counts.all).toBe(8);
    expect(counts.must_respond).toBe(1);
    expect(counts.transfer).toBe(2);
    expect(counts.injury).toBe(1);
    expect(counts.scout).toBe(1);
    expect(counts.contract).toBe(1);
    expect(counts.media).toBe(1);
    expect(counts.general).toBe(1);

    for (const cat of PORTAL_INBOX_CATEGORIES) {
      expect(
        filterInboxMessages(SAMPLE_MESSAGES, { category: cat }).length
      ).toBe(counts[cat]);
    }
  });

  it("returns localized Vietnamese metadata and tonal classes for every category", () => {
    expect(getInboxCategoryMeta("must_respond")).toMatchObject({
      label: "Cần phản hồi",
      tone: "amber",
    });
    expect(getInboxCategoryMeta("transfer")).toMatchObject({
      label: "Chuyển nhượng",
      tone: "emerald",
    });
    expect(getInboxCategoryMeta("injury")).toMatchObject({
      label: "Chấn thương",
      tone: "rose",
    });
    expect(getInboxCategoryMeta("scout")).toMatchObject({
      label: "Scout",
      tone: "sky",
    });
    expect(getInboxCategoryMeta("contract")).toMatchObject({
      label: "Hợp đồng",
      tone: "violet",
    });
    expect(getInboxCategoryMeta("media")).toMatchObject({
      label: "Truyền thông",
      tone: "sky",
    });
    expect(getInboxCategoryMeta("unknown_xyz")).toMatchObject({
      id: "general",
      label: "Chung",
      tone: "slate",
    });
  });

  it("classifies native response button tones accurately across English & Vietnamese", () => {
    // Emerald: accept / physio / confirm / approve
    expect(classifyResponseButtonTone("Accept Offer")).toBe("emerald");
    expect(classifyResponseButtonTone("Chấp nhận đề nghị")).toBe("emerald");
    expect(classifyResponseButtonTone("Leave with Club Physio")).toBe("emerald");
    expect(classifyResponseButtonTone("Để bác sĩ CLB điều trị")).toBe("emerald");
    expect(classifyResponseButtonTone("Confirm Selection")).toBe("emerald");
    expect(classifyResponseButtonTone("Xác nhận đăng ký")).toBe("emerald");

    // Rose: reject / dismiss / cancel / storm out
    expect(classifyResponseButtonTone("Reject Offer")).toBe("rose");
    expect(classifyResponseButtonTone("Từ chối đề nghị")).toBe("rose");
    expect(classifyResponseButtonTone("Dismiss Advice")).toBe("rose");
    expect(classifyResponseButtonTone("Bỏ qua")).toBe("rose");
    expect(classifyResponseButtonTone("Storm Out")).toBe("rose");
    expect(classifyResponseButtonTone("Hủy bỏ")).toBe("rose");

    // Amber: injection / caution / specialist / delay / negotiate
    expect(classifyResponseButtonTone("Give Protective Injection")).toBe("amber");
    expect(classifyResponseButtonTone("Tiêm giảm đau để ra sân")).toBe("amber");
    expect(classifyResponseButtonTone("Confirm Injection", "High risk")).toBe("amber");
    expect(classifyResponseButtonTone("Send to Specialist")).toBe("amber");
    expect(classifyResponseButtonTone("Delay for 1 Week")).toBe("amber");
    expect(classifyResponseButtonTone("Hoãn lại 1 tuần")).toBe("amber");
    expect(classifyResponseButtonTone("Đàm phán lại")).toBe("amber");
    expect(classifyResponseButtonTone("Giao cho Trợ lý")).toBe("amber");

    // Neutral: informational / generic actions without false substring hits
    expect(classifyResponseButtonTone("View Player Profile")).toBe("neutral");
    expect(classifyResponseButtonTone("Xem báo cáo tiềm năng")).toBe("neutral");
    expect(classifyResponseButtonTone("Book Training Pitch")).toBe("neutral");
    expect(classifyResponseButtonTone("")).toBe("neutral");
  });

  it("formats paragraphs cleanly and preserves FM27 chronological order while floating urgent priority tasks", () => {
    expect(formatInboxParagraphs("Đoạn 1\r\n\r\n  Đoạn 2 \n\n\nĐoạn 3")).toEqual([
      "Đoạn 1",
      "Đoạn 2",
      "Đoạn 3",
    ]);
    expect(formatInboxParagraphs("   \n  ")).toEqual([]);

    const passiveCanRespond = makeMessage({
      id: 20,
      sender: "Jesús Pérez",
      title: "Cập nhật mục tiêu cầu thủ",
      isRead: false,
      isPriority: false,
      canRespond: true,
      buttons: [],
    });

    // Chronological newest-first order from FM27 AllNews: [8 (read), 4 (unread), 20 (canRespond non-priority), 1 (priority), 2 (unread), 7 (responded priority)]
    const chronological = [
      SAMPLE_MESSAGES[7], // id 8: read general (newest ordinary)
      SAMPLE_MESSAGES[3], // id 4: unread scout
      passiveCanRespond,  // id 20: non-priority canRespond=true, buttons=[]
      SAMPLE_MESSAGES[0], // id 1: urgent unresponded priority
      SAMPLE_MESSAGES[1], // id 2: unread transfer
      SAMPLE_MESSAGES[6], // id 7: already-responded priority (stays in chronological place)
    ];

    // ONLY unresponded isPriority (id 1) floats to top; all others preserve exact FM27 order!
    expect(sortInboxMessages(chronological).map((m) => m.id)).toEqual([
      1, 8, 4, 20, 2, 7,
    ]);
  });
});

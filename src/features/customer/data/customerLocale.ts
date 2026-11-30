const unitLabels: Record<string, string> = {
  head: 'cái', kg: 'kg', pack: 'gói', loaf: 'ổ', bottle: 'chai', box: 'hộp',
  jar: 'hũ', tub: 'hộp', cup: 'hộp', bar: 'thanh', punnet: 'hộp', bag: 'bao', each: 'sản phẩm', carton: 'hộp', can: 'lon',
};

export const unitLabel = (unit: string) => unitLabels[unit] || unit;

/**
 * Shared customer-facing terms (PO 2026-12-01: every customer page is Vietnamese; staff pages stay English).
 * One term per concept; page-specific sentences stay in their component.
 */
export const CUSTOMER_COPY = {
  skipToContent: 'Bỏ qua đến nội dung chính',
  allStores: 'Tất cả cửa hàng',
  chooseStore: 'Chọn cửa hàng',
  exploreStores: 'Khám phá cửa hàng',
  allProducts: 'Tất cả sản phẩm',
  savedProducts: 'Sản phẩm đã lưu',
  allCategories: 'Tất cả danh mục',
  shopByCategory: 'Mua theo danh mục',
  products: (count: number) => `${count} sản phẩm`,
  stores: (count: number) => `${count} cửa hàng`,
  previousPage: 'Trang trước',
  nextPage: 'Trang sau',
  pageOf: (page: number, total: number) => `Trang ${page}/${total}`,
  productPages: 'Phân trang sản phẩm',
  tryAgain: 'Thử lại',
  inStock: 'Còn hàng',
  outOfStock: 'Hết hàng',
  viewProduct: (name: string) => `Xem ${name}`,
  viewCombo: 'Xem combo',
  combinedPrice: 'Tổng theo giá hiện tại',
  allItemsAvailable: 'Tất cả còn hàng',
  itemsAvailable: (available: number, total: number) => `${available}/${total} còn hàng`,
  moreItems: (count: number) => ` + ${count} sản phẩm khác`,
  viewCart: 'Xem giỏ hàng',
} as const;

/** Account menu of the customer header (the shared AvatarDropdown keeps English for staff pages). */
export const CUSTOMER_ACCOUNT_LABELS = {
  menu: 'Menu tài khoản', actions: 'Thao tác tài khoản', profile: 'Hồ sơ và bảo mật', signOut: 'Đăng xuất',
  avatar: 'Ảnh đại diện', fallbackName: 'Khách hàng', role: 'Khách hàng',
};

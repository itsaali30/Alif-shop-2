const typeDefs = `#graphql
  type Warehouse {
    warehouseID: Int!
    name: String!
    address: String
    lat: Float
    lng: Float
    contact: String
    status: String
    distanceKm: Float
    radiusKm: Float
  }

  type ServiceabilityResult {
    serviceable: Boolean!
    radiusKm: Float!
    distanceKm: Float
    warehouse: Warehouse
    message: String
  }

  type Category {
    categoryID: Int!
    name: String!
    imageUrl: String
    productCount: Int!
    inStockCount: Int!
  }

  type Variant {
    variantID: Int!
    productID: Int!
    sku: String
    unit: String
    baseUnit: String
    conversionFactor: Float
    mrp: Float!
    salePrice: Float!
    discountPercent: Int!
    imageUrl: String
    images: [String!]!
    stockQty: Int!
    baseStockQty: Float
  }

  type Product {
    productID: Int!
    categoryID: Int
    categoryName: String
    subCategoryID: Int
    name: String!
    description: String
    imageUrl: String
    images: [String!]!
    taxRate: Float!
    variantID: Int!
    sku: String
    unit: String
    mrp: Float!
    salePrice: Float!
    discountPercent: Int!
    stockQty: Int!
    warehouseID: Int!
    variants: [Variant!]!
    nutritionSpecs: [String!]!
  }

  type Customer {
    customerID: Int!
    name: String!
    email: String
    phone: String
    avatarUrl: String
    defaultWarehouseID: Int
    createdAt: String
  }

  type CustomerAddress {
    addressID: Int!
    customerID: Int!
    label: String
    addressLine1: String!
    landmark: String
    area: String
    city: String
    lat: Float!
    lng: Float!
    isDefault: Boolean!
    distanceKm: Float
    radiusKm: Float
    nearestWarehouseID: Int
    nearestWarehouseName: String
    isServiceable: Boolean!
  }

  type WalletLedgerEntry {
    ledgerID: Int!
    type: String!
    amount: Float!
    balanceAfter: Float!
    description: String
    referenceID: String
    createdAt: String!
  }

  type WalletInfo {
    walletID: Int!
    customerID: Int!
    balance: Float!
    currency: String!
    ledger: [WalletLedgerEntry!]!
  }

  type CustomerProfile {
    customer: Customer!
    addresses: [CustomerAddress!]!
    wallet: WalletInfo!
    recentOrdersCount: Int!
  }

  type AuthPayload {
    token: String!
    customer: Customer!
    addresses: [CustomerAddress!]!
    mergedCartItems: [ValidatedCartItem!]
  }

  type OtpResponse {
    sent: Boolean!
    message: String!
    demoOtp: String
  }

  input CartItemInput {
    productID: Int!
    variantID: Int!
    qty: Int!
  }

  type ValidatedCartItem {
    productID: Int!
    variantID: Int!
    name: String!
    unit: String
    imageUrl: String
    price: Float!
    mrp: Float!
    requestedQty: Int!
    approvedQty: Int!
    availableStock: Int!
    lineTotal: Float!
    outOfStock: Boolean!
  }

  type CartValidationResult {
    valid: Boolean!
    warehouseID: Int!
    items: [ValidatedCartItem!]!
    subtotal: Float!
    mrpTotal: Float!
    savings: Float!
    deliveryFee: Float!
    handlingFee: Float!
    tax: Float!
    grandTotal: Float!
    issues: [String!]!
  }

  type OrderItemDetail {
    orderItemID: Int!
    orderID: Int!
    variantID: Int!
    productID: Int
    name: String!
    unit: String
    imageUrl: String
    qty: Int!
    price: Float!
    subtotal: Float!
    status: String
  }

  type OrderSummary {
    orderID: Int!
    orderNo: String!
    customerID: Int!
    storeID: Int!
    warehouseID: Int!
    warehouseName: String
    addressText: String
    finalAmount: Float!
    deliveryFee: Float!
    tax: Float!
    totalDiscount: Float!
    status: String!
    orderType: String
    dispatchBinId: String
    paymentStatus: String!
    paymentMethod: String
    deliveryTimeEstimate: String
    deliveryCode: String
    createdAt: String!
    itemsCount: Int!
    items: [OrderItemDetail!]!
  }

  type OrderDetail {
    orderID: Int!
    orderNo: String!
    customerID: Int!
    storeID: Int!
    warehouseID: Int!
    warehouseName: String
    warehouseLat: Float
    warehouseLng: Float
    address: CustomerAddress
    totalMRP: Float!
    totalDiscount: Float!
    tax: Float!
    deliveryFee: Float!
    finalAmount: Float!
    status: String!
    orderType: String
    dispatchBinId: String
    paymentStatus: String!
    paymentMethod: String
    deliveryTimeEstimate: String
    deliveryCode: String
    createdAt: String!
    items: [OrderItemDetail!]!
    lockTtlSeconds: Int!
  }

  type OrderLockStatus {
    orderID: Int!
    locked: Boolean!
    ttlSeconds: Int!
  }

  type CreateOrderResult {
    orderID: Int!
    orderNo: String!
    finalAmount: Float!
    status: String!
    deliveryCode: String
  }

  type PaymentInitResult {
    orderID: Int!
    paymentID: Int!
    lockTtlSeconds: Int!
    expiresAt: String!
    amount: Float!
    paymentMethod: String!
  }

  type PaymentConfirmResult {
    success: Boolean!
    orderID: Int!
    paymentID: Int!
    status: String!
    paymentStatus: String!
    deliveryCode: String
    message: String!
    kafkaPublished: Boolean!
  }

  type RepeatOrderResult {
    items: [ValidatedCartItem!]!
    unavailableNames: [String!]!
    addedCount: Int!
  }

  type SupportTicket {
    ticketID: Int!
    customerID: Int!
    orderID: Int
    category: String!
    subject: String!
    message: String!
    status: String!
    resolution: String
    createdAt: String!
  }

  type Notification {
    notificationID: Int!
    type: String!
    title: String!
    message: String!
    targetRoute: String
    isRead: Boolean!
    createdAt: String!
  }

  type ReplacementEligibility {
    eligible: Boolean!
    orderID: Int!
    orderItemID: Int!
    variantID: Int!
    itemName: String!
    itemPrice: Float!
    qty: Int!
    warehouseID: Int!
    liveStockQty: Int!
    recommendedResolution: String!
    reasonNote: String!
  }

  type ReplacementInfo {
    replacementID: Int!
    orderID: Int!
    orderItemID: Int!
    variantID: Int!
    itemName: String!
    reason: String!
    photoProofUrl: String
    resolutionType: String!
    replacementOrderID: Int
    refundAmount: Float
    status: String!
    createdAt: String!
  }

  type ReplacementSubmitResult {
    replacementID: Int!
    photoProofUrl: String
    liveStockQty: Int!
    recommendedResolution: String!
  }

  type ReplacementConfirmResult {
    replacementID: Int!
    resolutionType: String!
    replacementOrderID: Int
    refundAmount: Float
    walletBalance: Float
    status: String!
    message: String!
  }

  input ReturnItemInput {
    orderItemID: Int!
    qty: Int!
    reason: String
  }

  type OrderReturnItemInfo {
    returnItemID: Int!
    orderItemID: Int!
    name: String!
    unit: String
    qty: Int!
    price: Float!
    reason: String
  }

  type OrderReturnInfo {
    returnID: Int!
    returnNo: String!
    orderID: Int!
    orderNo: String!
    customerID: Int!
    reason: String
    resolutionType: String
    totalRefundAmount: Float!
    status: String!
    pickupCode: String
    riderName: String
    pickerName: String
    createdAt: String!
    items: [OrderReturnItemInfo!]!
  }

  type OrderReturnResult {
    returnID: Int!
    returnNo: String!
    status: String!
    pickupCode: String
    totalRefundAmount: Float!
    message: String!
  }

  type PresignedUploadResult {
    uploadUrl: String
    publicUrl: String!
    objectKey: String!
  }

  type Query {
    nearestWarehouse(lat: Float!, lng: Float!): ServiceabilityResult!
    warehouses: [Warehouse!]!
    categories(warehouseID: Int!): [Category!]!
    products(warehouseID: Int!, categoryID: Int, query: String, limit: Int): [Product!]!
    product(productID: Int!, warehouseID: Int!): Product
    searchSuggestions(warehouseID: Int!, query: String!): [Product!]!
    me: Customer
    customerProfile(customerID: Int!): CustomerProfile
    customerAddresses(customerID: Int!): [CustomerAddress!]!
    wallet(customerID: Int!): WalletInfo!
    supportTickets(customerID: Int!): [SupportTicket!]!
    notifications(customerID: Int, warehouseID: Int): [Notification!]!
    validateCart(warehouseID: Int!, items: [CartItemInput!]!): CartValidationResult!
    orders(customerID: Int!): [OrderSummary!]!
    order(orderID: Int!): OrderDetail
    orderLockStatus(orderID: Int!): OrderLockStatus!
    replacementEligibility(orderID: Int!, orderItemID: Int!, warehouseID: Int!): ReplacementEligibility!
    replacementByOrder(orderID: Int!): ReplacementInfo
    customerReturns(customerID: Int!): [OrderReturnInfo!]!
    orderReturn(returnID: Int!): OrderReturnInfo
    presignedProofUpload(filename: String!): PresignedUploadResult!
  }

  type Mutation {
    signup(name: String!, email: String!, phone: String!, password: String!, lat: Float, lng: Float, addressLine1: String): AuthPayload!
    login(identifier: String!, password: String!, guestCart: [CartItemInput!]): AuthPayload!
    requestOtp(identifier: String!): OtpResponse!
    resetPasswordWithOtp(identifier: String!, otp: String!, newPassword: String!): Boolean!
    updateProfile(customerID: Int!, name: String, phone: String, avatarBase64: String): Customer!
    addAddress(customerID: Int!, label: String!, addressLine1: String!, landmark: String, area: String, city: String, lat: Float!, lng: Float!, isDefault: Boolean): CustomerAddress!
    deleteAddress(customerID: Int!, addressID: Int!): Boolean!
    setDefaultAddress(customerID: Int!, addressID: Int!): CustomerAddress!
    topUpWallet(customerID: Int!, amount: Float!, method: String!): WalletInfo!
    createSupportTicket(customerID: Int!, orderID: Int, category: String!, subject: String!, message: String!): SupportTicket!
    markNotificationRead(notificationID: Int!): Boolean!
    syncSessionCart(sessionID: String!, warehouseID: Int!, items: [CartItemInput!]!): Boolean!
    createOrderFromCart(customerID: Int!, warehouseID: Int!, addressID: Int, deliveryAddress: String, lat: Float, lng: Float, couponCode: String, items: [CartItemInput!]!): CreateOrderResult!
    initiatePaymentLock(orderID: Int!, paymentMethod: String!): PaymentInitResult!
    confirmPayment(orderID: Int!, paymentID: Int!, status: String): PaymentConfirmResult!
    repeatOrder(orderID: Int!, warehouseID: Int!): RepeatOrderResult!
    submitReplacement(orderID: Int!, orderItemID: Int!, customerID: Int!, warehouseID: Int!, reason: String!, photoBase64: String, photoUrl: String): ReplacementSubmitResult!
    confirmReplacementResolution(replacementID: Int!, resolutionType: String!): ReplacementConfirmResult!
    submitOrderReturn(orderID: Int!, customerID: Int!, reason: String!, resolutionType: String, items: [ReturnItemInput!]): OrderReturnResult!
  }
`;

module.exports = typeDefs;

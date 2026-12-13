# ADR-0009：建立法律文件版本、接受记录与隐私请求领域

- Status: Proposed
- Date: 2026-12-14
- Context: V1 没有独立 Legal Center；全球运营需要准确知道用户看到和接受了哪个版本，并处理数据主体请求。

## Decision

- 新增 Legal 模块，拥有 LegalDocument、LegalDocumentVersion、LegalAcceptance、ConsentRecord、PrivacyRequest 和 RetentionRule。
- 已发布版本不可原位覆盖；更改通过新版本发布。
- 合同接受、隐私告知记录和可选 Consent 分开存储；不得将可选追踪/营销 consent 与 Terms acceptance 捆绑。
- 接受记录关联 Member、准确版本、语言、jurisdiction、时间和最小必要审计元数据。
- 重大条款变更可要求重新接受；是否重大由版本发布流程明确标记。
- 隐私请求覆盖访问、更正、导出、删除、限制处理和投诉。
- 数据保留由 RetentionRule 管理，并允许有期限、有理由的法律保留例外。
- 法律文件按地区启用；缺少适用版本时，不开放依赖该文件的功能。

## Consequences

- 需要 Legal Admin 权限、双人复核或发布审批、版本回滚策略（只能撤回当前发布状态，不能删除历史版本）。
- 敏感接受证据和隐私请求不得被公共缓存、搜索索引或普通日志记录。
- 具体法律文本、法律依据和处理时限必须由目标地区法律顾问确认。

# Phase 3 human checkpoint

PHASE3ACCEPTED, independently verified by GPT-6 Astra Medium on 2026-10-07 America/Edmonton (2026-10-08 UTC). Both consolidated findings are closed. No requested Phase3 work remains.

Acceptance: `PHASE_3_ACCEPTANCE.md`. Immutable accepted inventory: `tests/fixtures/import-phase-3-slice-12-hashes.json`, SHA256 **3b09fcfe0f3da64240680f6ab0fa6d4dcc0cd7775844cfc1012fc82b0f3f28aa**. Full exact files/hashes: `PHASE_3_CHECKPOINT_CANDIDATE.json`; complete current importer diff: `PHASE_3_CHECKPOINT_CANDIDATE.diff`, SHA256 **8a31cf04ad0846e85eb4423ec5796d0f9df76d1e8eec7a8ba58fdc4576057cf5**. That HEAD comparison includes earlier accepted uncommitted work; it does not attribute every edit to this run.

128 current importer files:34 unchanged from HEAD,5 modified,89 new. Slice12 has33candidate files and95protected files, with only the previously authorized import page and test-helper supersessions. The two audit corrections changed10authorized Slice12 files. Frozen Slice10 and Slice11 inventories remain exact, and all10retired hashes remain absent.

Validation:46/46focused,5/5independent correction controls,65/65Slice11,120/120Slice10,196/196accepted,211/211foundations,179/179legacy and270/270UI/Calendar. Full repository3210/3211,514suites,0cancel/skip/todo: sole known unchanged Account stale-empty test-harness failure. Actual unchanged working-tree TypeScript, zero-warning targeted lint, whitespace and exact hashes passed. Local synthetic desktop/mobile browser evidence verifies explicit ISO currency/unchecked acknowledgment and keyboard-operable ordered transforms. No live-data verification was performed.

HEAD **ffa03c9c743e2684e603d157f5d20ebdfe94a7ad**. Staging empty. This workflow made no commit, push, deployment or production write. Unrelated concurrent work remains preserved.

User's existing directive authorizes continuing into Phase4. The next action is a separate Astra architecture contract for resumable workers/persistence/progress, including remaining roadmap scope and linked-session retention/quota lifecycle. Sol implements only after that contract. This checkpoint does not authorize Git writes, deployment or live data changes.

## Exact current files

| File | HEAD comparison | SHA256 |
| --- | --- | --- |
| `app/app/trades/import/actions.ts` | unchanged-from-HEAD | `d1c234633414813dfca3488fe5206b7151b95f0e7e15a99288e57ed1880f4a35` |
| `app/app/trades/import/handoff-actions.ts` | new-to-HEAD | `b4400e1726605165110e205e72fc23479efd604514bb1fd49f93046ba97872be` |
| `app/app/trades/import/inspection-actions.ts` | new-to-HEAD | `76ecb1c84c38f590b759197da5a279b342ae47fd22914ca823678e177bb38718` |
| `app/app/trades/import/mapping-actions.ts` | new-to-HEAD | `b6d65699d7aa2f73ba9e969d59cb42f6aa35484b7d13701db76223c0e298b3ef` |
| `app/app/trades/import/page.tsx` | modified-from-HEAD | `978bf041b52907c1e13aea854845a4c8a37df8f4478f0b43e6b924a65c380886` |
| `app/app/trades/import/preview-actions.ts` | new-to-HEAD | `23545cc7a3fc26e64b97b47bfbc164150fa7be12463a18a7d79b671fcc947e88` |
| `app/app/trades/import/recovery-actions.ts` | new-to-HEAD | `e44676daaf1c47b3b31b28d1e1db83ce9a9a870d45f580358f7f8362fbfce783` |
| `app/app/trades/import/workflow-actions.ts` | new-to-HEAD | `03b4b01a8b35ea3e9d1217b4f2af82ed5aab08acf23ff700a7ec2eddf5b069ba` |
| `components/app/TradeImport.tsx` | unchanged-from-HEAD | `1d509411c8248d1115df93272d332d2bcfd31df1312ccc0242c9c3986ad3a304` |
| `components/app/import/GenericTradeImport.tsx` | new-to-HEAD | `ee811cfbbbc2e02b74006115ec5ed09403ef270dd63afaa77cd5c877adb18c4c` |
| `components/app/import/ImportConfirmationReview.tsx` | new-to-HEAD | `471e03b69b50af5926d1c5812d64532fab48a23782e70ecfc96c128826357970` |
| `components/app/import/ImportContextEditor.tsx` | new-to-HEAD | `ce2f82bdecc1ceec5f1c5b54ad7b3fd2c6ffbfc7ef76f2eb88a28d526c511dd2` |
| `components/app/import/ImportFields.tsx` | new-to-HEAD | `093c4637d78ac7bcaa1b5442a517e62a50f651252e1141e9538d9d0639f076ef` |
| `components/app/import/ImportMappingEditor.tsx` | new-to-HEAD | `e5e39363b57d9f898e9bbb8b24e95171c87a9ae646609b10cef2b2ad37786786` |
| `components/app/import/ImportPreview.tsx` | new-to-HEAD | `6e9fee07c4e016176d7aa5bb9c0dccbcb255759744e7a86d419705dad90c4f7b` |
| `components/app/import/ImportSavedMappings.tsx` | new-to-HEAD | `43af9d2073497e45c260c36305c2ca0e69b59f58136abf66fc5766a85d4dd088` |
| `components/app/import/ImportSessionRecovery.tsx` | new-to-HEAD | `922dbd41f45f4a3c1a86662ef112e9a14783079afdf0a36d8176c327183b8fea` |
| `components/app/import/ImportSourceInspection.tsx` | new-to-HEAD | `f389b727d2a0c71cdd5906e0bc7b307ad89190b621798b98523e55f362315f2f` |
| `components/app/import/TradeImportEntry.tsx` | new-to-HEAD | `29bf87075dd9b40071ec67c54bdd92417b57eae42737b0753c0bfa7c7f27c6d1` |
| `components/app/import/import-client-port.ts` | new-to-HEAD | `36495ec1c46d5552d89e8665191e94ac4dc7b5112f7a160f28f512db19d1c409` |
| `docs/import-financial-contract.md` | unchanged-from-HEAD | `8f7057335ea9cc1afb4f4d587eafaaa5f0075f83de35af5a450224dcb9447e79` |
| `docs/import-phase-1.md` | unchanged-from-HEAD | `0f46e5bad32314b0a516a2f581199c77514d2ab2b66ef9ce37d4e61dd2777ef5` |
| `docs/import-phase-2.md` | unchanged-from-HEAD | `5814cc1c2a4021fce7a24eed1669c782cd3f3680a5cef42bc39e24d5c7a71dc2` |
| `docs/import-phase-3-slice-10.md` | new-to-HEAD | `24ae801208866c965287db87ee86fa581e56faab724833e57bbd7eacaf62e657` |
| `docs/import-phase-3-slice-11.md` | new-to-HEAD | `3f598679caaf875feeb74a8429e8e8ce0b445ae97256a3f56e2d3775994815a4` |
| `docs/import-phase-3-slice-12.md` | new-to-HEAD | `2f8d481272951e1920f31f94d7f956fc477945022fa9c44cbad5bec09027a53a` |
| `firestore.indexes.json` | modified-from-HEAD | `90b970271d37b90516b9a745fe367445abe00d11be6c41fba6745248f5259f7c` |
| `firestore.rules` | unchanged-from-HEAD | `66909aac03230846ff48df37c019ce1b8c245c94b897afc1b2243e751865cd8d` |
| `lib/firestore/import-coverage.ts` | unchanged-from-HEAD | `eef01d13e1168b439d0ebb67faecfa4fe432d3b9aeae78b949bf02fd8dd010cc` |
| `lib/firestore/import-job-handoff.ts` | new-to-HEAD | `3fd0a2119c7fcc100fba3a7fe8c2ac1219c200c041376bd951a6b4f96385a269` |
| `lib/firestore/import-jobs.ts` | unchanged-from-HEAD | `686ef1e0dd5b3132a9d65bc7456b8fe22cc2a0fe0adfa3dd5b262db7f7c809f4` |
| `lib/firestore/import-mappings.ts` | new-to-HEAD | `8e896e8a6c44ef3c4d8afc42d787e680b0352dea7cdf2be812581b4da999c747` |
| `lib/firestore/import-preview-recovery.ts` | new-to-HEAD | `cca719eb82c8dc84091f98267fccbbf0ecdb9e2a34001c1b0d62b5a189f8a46f` |
| `lib/firestore/import-session-internals.ts` | new-to-HEAD | `ac5a147c35e31002e8ed95efcf14e1ee63088211705aeace529f0474b2120ed4` |
| `lib/firestore/import-sessions.ts` | new-to-HEAD | `8edd79628dbf6d1620cd337ae50d978cb672ae2772502f7d1413017c5660740f` |
| `lib/firestore/imports.ts` | unchanged-from-HEAD | `d723cf7b72f1c4446d691f4f04f91be8e82c76ed58992685ce5a149f9600886e` |
| `lib/server/import-handoff.ts` | new-to-HEAD | `3d4405e67ecbdc2683ce7fa68de88d2b04f93a9cea1dce87fcca043d9bdd27a8` |
| `lib/server/import-inspection.ts` | new-to-HEAD | `fdf7e8535f13c8ba1d3f8eac192d8babc68f59e0b404515ea3c85cc956872013` |
| `lib/server/import-mappings.ts` | new-to-HEAD | `d3bd520950ea278cbf6e6338e18688a2e5d63fc10189032fc8a8945227f222fa` |
| `lib/server/import-preview-recovery.ts` | new-to-HEAD | `4ad7924e8f0b73dc2adcd19b5331d6de195e5dfb15f3f83bbd56903ffe3ba707` |
| `lib/server/import-preview.ts` | new-to-HEAD | `c8771a90986da5c0c6373fef70b940d0a4e5aa930f4e345f0c50f6e7b93a673e` |
| `lib/server/import-workflow.ts` | new-to-HEAD | `a5100f47fa09138a38b40e724f0a76d9c505d0f83cbea82d13db98c5b6058f48` |
| `lib/trading/import/adapters/trade-the-pool.ts` | unchanged-from-HEAD | `3450755bd18ac5bb0da87dd544005f736fd089dfbd31775f8f36ff907273bda3` |
| `lib/trading/import/canonical-validation.ts` | unchanged-from-HEAD | `e087b52fdcba510f24dad26876bb53420358aa72d70766c981e8a4265a212e1e` |
| `lib/trading/import/canonical.ts` | unchanged-from-HEAD | `2bbe63157d03661ac3510c9ea726ad409dcd6af9dadd95f43320aa32d23beb2a` |
| `lib/trading/import/contract-runtime.ts` | unchanged-from-HEAD | `92eb5e99f7e84f0731be3c05cf4b8964fdec2544904648d6a040c61afef4f0bd` |
| `lib/trading/import/csv.ts` | unchanged-from-HEAD | `07497bba1c70e525b97dda6997bd3bec049278ceb9abcb987e1b14a4bb6bcf96` |
| `lib/trading/import/event-identity.ts` | unchanged-from-HEAD | `7c96483dad9c7bf781c9e5f70151a96af77a3ed8acf4ba8a70b61079b909ff47` |
| `lib/trading/import/execution-cost-contract.ts` | new-to-HEAD | `f4bb2a51e09071bf1cd668e345b6a077ede6a4c1fb364993bc33f8ada52e4870` |
| `lib/trading/import/financial-groups.ts` | unchanged-from-HEAD | `9dfae0b87db62e56f5d3e5cf5d89bdc02b175f655491b26834ba7ee906189306` |
| `lib/trading/import/financial-observations.ts` | unchanged-from-HEAD | `afd3a352d6bababb2fe64030a72428b9269f00d3144bec7b18dfff18ec735207` |
| `lib/trading/import/generic-evaluation.ts` | new-to-HEAD | `8df0c2b56bc75a19a2ea2856b5ef5ae8780d829c664761508e467ffa84c97a46` |
| `lib/trading/import/generic-provenance.ts` | new-to-HEAD | `a681448a40ec082a1c3c6e7fe8999b34eed139f554c65a9cf779c089a3054bc1` |
| `lib/trading/import/identity.ts` | unchanged-from-HEAD | `6e225c9ca974af67fa4ea22fff5503866bb6a3db440411af7ca06e6bfabb13c3` |
| `lib/trading/import/import-ui-labels.ts` | new-to-HEAD | `d5d38cab93d6c73a8b2a5e58dde5cdb31e8cc5e874ca43c9d49fd26f7756aab8` |
| `lib/trading/import/import-ui-state.ts` | new-to-HEAD | `fcfc90187ab784800a66337991d71c593b261abbe49a4911f909203f527a1917` |
| `lib/trading/import/inspection.ts` | new-to-HEAD | `8d21875f300399f190b41f7dc0a3604fc6410038d1aa4ade24bbb47b27a71364` |
| `lib/trading/import/jobs.ts` | unchanged-from-HEAD | `c668a7afa3ddb5d625afde2f79e4a89f326a1b6555beb333ac274d64bd10481e` |
| `lib/trading/import/legacy-bridge.ts` | unchanged-from-HEAD | `6339ddf69dcf8bfa7c57b209f31d835071cab019e20c40e1e8c12c4ece75953f` |
| `lib/trading/import/mapping-confirmations.ts` | new-to-HEAD | `b3833edb6119847818f6bd6ed507ac39c88ef575f00eb3d530466124eaacf2b8` |
| `lib/trading/import/mapping-draft.ts` | new-to-HEAD | `21c7da90b7bfd55d5790df983b7e472cb5f1d1dc00e61cd41287946705877400` |
| `lib/trading/import/mapping-review-state.ts` | new-to-HEAD | `c6d8c113b8fe155a217fc09d5704061a3d08759263915e2b6155b6ace71d4489` |
| `lib/trading/import/mapping-spec.ts` | modified-from-HEAD | `bffe6355cc7304dbdb12c4b4c94e70433739c92d216162ab17e99c01ad0148e3` |
| `lib/trading/import/mapping-suggestions.ts` | new-to-HEAD | `73ccc98540ef9d3b7c486a2969bde5e26436bd33fae3231363ba14a67ef880c2` |
| `lib/trading/import/mapping-workflow.ts` | new-to-HEAD | `10b1b4fb6bbd064cb1b5347115640e200dc1c670b551d845c5bd3b985d748466` |
| `lib/trading/import/origin-contract.ts` | unchanged-from-HEAD | `d74af36f0301828b602dce7af0555d68dc631d7bc1648aa729bca008147f1edb` |
| `lib/trading/import/preview-approval.ts` | new-to-HEAD | `3989cb3862c5a735eb3c375a83390f58ca0f4800c7b3746be41ff9f10c642230` |
| `lib/trading/import/preview.ts` | unchanged-from-HEAD | `3a68f90ed1dabdf3f4f2e1a51ecc3e2b6bf90d2d01cbd0fb8deaea47ed8acebe` |
| `lib/trading/import/provenance.ts` | modified-from-HEAD | `ffc36f125841fc6ea70de8af0dcf0c49ff0c04a2dbba65625514fd64d921930b` |
| `lib/trading/import/reconstruct.ts` | unchanged-from-HEAD | `f982d0721c6a67c9c3be0d1f9365ce038be3081726279d0b32a9eb093c8934ba` |
| `lib/trading/import/registry.ts` | unchanged-from-HEAD | `ca0df94f0f86136e4a04150781d4f6e7341b8e5fe744e02350b34e38ff7a62a3` |
| `lib/trading/import/retained-source.ts` | new-to-HEAD | `09e4952d13ec2bd054c1eed8d2a58da3cd42313efb0c7f21b9cbb4c2c577ab25` |
| `lib/trading/import/saved-mapping-contract.ts` | new-to-HEAD | `023ab92bf88bb73744c6b2278d8e7910bb4a843b61a08c25332ff6d60753e8f4` |
| `lib/trading/import/schema-fingerprint.ts` | unchanged-from-HEAD | `01e825d8f72c2e65d0f7d1cf0b5d2b0e8d3e2d50332e1d68b165c3c6c5feeb93` |
| `lib/trading/import/session-contract.ts` | new-to-HEAD | `6d8e11328944de17757e9d2de2e3aca642f96fa268bb9220038558a67b5a1ad6` |
| `lib/trading/import/session-handoff-contract.ts` | new-to-HEAD | `64c1e84e56f4c21bc62fdba5f053fe8e97d144e07fc1c3f6a21a3b8f2ae75573` |
| `lib/trading/import/session-inspection-contract.ts` | new-to-HEAD | `a532d4d80c2ff81412b3c1c3b5210cd482f29fcd83ef138bf7c273e2cde5f1ff` |
| `lib/trading/import/session-preview-contract.ts` | new-to-HEAD | `87c9f69f69e62aa05c0acafe8dd04a3679082255e6a6696568e1e94a523891b9` |
| `lib/trading/import/session-preview-recovery-contract.ts` | new-to-HEAD | `d7860b62a0df9bfbc24695cb859b28c1817c343845bc26ba0d8e9403f801f706` |
| `lib/trading/import/session-review-action-contract.ts` | new-to-HEAD | `39248909f72ee142f78872c5762eb3b8a0ad727b4be46586bd7e8b460aa9a413` |
| `lib/trading/import/session-review-contract.ts` | new-to-HEAD | `147bd571d23c9c8ec3398379f07b710c94c6b3a09aea23754d387cf9ec5fd87f` |
| `lib/trading/import/source.ts` | unchanged-from-HEAD | `b0aac8debc8efc8c786afe3f5e4ca5da7ea2cdbec8473211cf12017960012a4a` |
| `lib/trading/import/time-contract.ts` | unchanged-from-HEAD | `4490ebc8e30477eaa6abc6da21588828806d79d3113a38ec8e4310ffdd99f89d` |
| `lib/trading/import/workflow-contract.ts` | new-to-HEAD | `e29775fbdd24b8a707508e988d70a182e858609a2b4682ad96aa26b397965bbb` |
| `scripts/import-ui-preview.mjs` | new-to-HEAD | `5f032d1482ea1f321c3c7376b9af74c0698cb49add178dae99cf1fafd0d2b611` |
| `tests/fixtures/import-ui-preview.tsx` | new-to-HEAD | `f477cb5686cbda759dc2c7c52f020ac51968de50c22faf24d205f87b4c1eb01a` |
| `tests/helpers/import-firestore.ts` | modified-from-HEAD | `4e60461de1e8b62a6928f8fba97b10b2bc355c3a6d812e43ef368febf267b81e` |
| `tests/helpers/import-phase-3-slice-10.ts` | new-to-HEAD | `6e55ff2550c2b5a9e270a4c260bb02e46ec046fe1ea489d1d9bbe21badb9a234` |
| `tests/helpers/import-phase-3-slice-11.ts` | new-to-HEAD | `43dc1fff05ea777bf41e1d3c1c4ef0b8dc009257efe481a732b5cdab1e5a4954` |
| `tests/helpers/import-phase-3-slice-12.ts` | new-to-HEAD | `e1a97047f2952bb9e4f390780a1cc62832ff26eda7856f6322c44c6a1655f822` |
| `tests/import-duplicate-repository.test.ts` | unchanged-from-HEAD | `a144a8d5c7ae6265c9e1140e4ccd8d0da9179615eeca25274761559ae515ef6a` |
| `tests/import-parser-foundation.test.ts` | unchanged-from-HEAD | `48fa35eed0f2bb61b08d348123a65a1b364940671c5e54310519f685d4cb3cb7` |
| `tests/import-phase-2-corrections.test.ts` | unchanged-from-HEAD | `e4db5f3eb9b68b14860c140749c0022628c31d6f885d1ffe74b31c3275e2cc4c` |
| `tests/import-phase-2.test.ts` | unchanged-from-HEAD | `45a2148ade4e62bcb003ac0ca73436106fc532124fbb36bf926ebbf6860bd31f` |
| `tests/import-phase-3-contract.test.ts` | new-to-HEAD | `9a2d8ab21604d91fabd41ec53bf0c7be199ea3daedbd4dee505a8782cbc11996` |
| `tests/import-phase-3-financial-addendum.test.ts` | new-to-HEAD | `b3dcce5affb7698c06316cbbc087d40bbc0e530403e87cffd56757f8d8f01c03` |
| `tests/import-phase-3-generic-evaluation.test.ts` | new-to-HEAD | `51f0f97da7d6f8df6d7a1f2fc83878b336da4ffa8bb3749d11b7f71ef240aa3d` |
| `tests/import-phase-3-generic-provenance.test.ts` | new-to-HEAD | `cda0694bad37e5265526c90be4d1607a7331da20e51f933ad3b6c42a78b7b73e` |
| `tests/import-phase-3-handoff-actions.test.ts` | new-to-HEAD | `94230250b36d29bdd6bc5338bac72cd5eef2fe924a49157aa5f30af2545d4f60` |
| `tests/import-phase-3-handoff-contract.test.ts` | new-to-HEAD | `e41043638d8fbeee41974595c3bb35fd159917f5635b87b939339f7d3ccf530a` |
| `tests/import-phase-3-handoff-repository.test.ts` | new-to-HEAD | `6aff55ab0ec562af4f4d8cd793cafdb000d044082e630b621be5a38d18fe4d08` |
| `tests/import-phase-3-inspection-actions.test.ts` | new-to-HEAD | `707422441420fea0c468cf5df5e374e29c015edbe398fc9f1f4a2529349454e6` |
| `tests/import-phase-3-inspection-contract.test.ts` | new-to-HEAD | `9e49f1cf4d39484f42b4d4a9e65586cd1e065b5c3e4b503e5d54aa9f0d458797` |
| `tests/import-phase-3-inspection-service.test.ts` | new-to-HEAD | `bc8549b0bba81779b05e9892efbefd6bd5e062fc51c81562a482bdda0c96313a` |
| `tests/import-phase-3-legacy-bridge.test.ts` | new-to-HEAD | `28bc957aea2fec1b37e5cba3ce9628d18416a7b575d946f12776657b9973c179` |
| `tests/import-phase-3-mapping-confirmations.test.ts` | new-to-HEAD | `36888c408a79798d0a853751b38b06aef6c53080af5f31ff4e1676f2f6dcc45e` |
| `tests/import-phase-3-mapping-workflow.test.ts` | new-to-HEAD | `4c58cb549ecc66d810cfaecfd4ab9c1a451872ea336e4da9ad3d34ef83c09831` |
| `tests/import-phase-3-preview-approval.test.ts` | new-to-HEAD | `66eff0abf9e12238e2b9728805a5a9df05367c5256862b506065dddf8dfc822c` |
| `tests/import-phase-3-preview-recovery.test.ts` | new-to-HEAD | `589f976062075bb22bd7edc07a130d22328d0b83b3a687659f9995a614673526` |
| `tests/import-phase-3-review-state.test.ts` | new-to-HEAD | `6e4a6d5a878c4bfb5d88a7284fbd197cd866aa4abd7001dd5af68a5aa5fa4820` |
| `tests/import-phase-3-saved-mapping-actions.test.ts` | new-to-HEAD | `a4b6c9f501cd89ee9edb7afc9fa47d63cb8d198ae574e068d66cb68efda5c988` |
| `tests/import-phase-3-saved-mapping-contract.test.ts` | new-to-HEAD | `d4cc676cf675273c755e9fb2fd4c4c987c3ad6facca388b0716b0ed70d9f328d` |
| `tests/import-phase-3-saved-mapping-repository.test.ts` | new-to-HEAD | `7528101755ae4d6ba94603b9442d7e98e8d8ceec2a943d628d2c489727f8d70d` |
| `tests/import-phase-3-session-actions.test.ts` | new-to-HEAD | `62f37a608f4d20901cadd05e674062059fcf38ce7ebdc8433994f59afbed21ec` |
| `tests/import-phase-3-session-preview-actions.test.ts` | new-to-HEAD | `376de8c959dc325fc674712b889d0376963eda5bbaf4c04ee3c7c86931ae0164` |
| `tests/import-phase-3-session-preview-contract.test.ts` | new-to-HEAD | `e0b2fb78bd1fce0a70da3f485e61e54de32e6294f929acb5d9b4b60b3bd2bc1b` |
| `tests/import-phase-3-session-preview-repository.test.ts` | new-to-HEAD | `f1bbad832ba027a1567ea8779aafda219415d61c891e6bdff98f288a25ae6443` |
| `tests/import-phase-3-session-repository.test.ts` | new-to-HEAD | `6b770a6a6b6dc1804c948e56e4e3d9cb4df45fb123be73381a2ce012f124bef0` |
| `tests/import-phase-3-session-review-actions.test.ts` | new-to-HEAD | `ec3d9b5c0d246c116277f7ad76a37ef9bcdb2a23783a96dc8a8f3f4b549f95aa` |
| `tests/import-phase-3-session-review.test.ts` | new-to-HEAD | `9a96e9180be0ee3bba585a9025c3438ccc24e47d4619205246cec0f6f2896913` |
| `tests/import-phase-3-source.test.ts` | new-to-HEAD | `1fe69e0d37f651e738f23ee47bbf80b5925c6cdbe8e91234610f0e9792ce896d` |
| `tests/import-phase-3-suggestions.test.ts` | new-to-HEAD | `4e698e44e907fdf6ccbbfab11624d5ae6c06c83b2c4669e267e05b777e8924c4` |
| `tests/import-phase-3-ui-end-to-end.test.ts` | new-to-HEAD | `4dd2e1ed4d07786d26cf4510ae9b9312fcc98af5ec20032bb4390f208d32844d` |
| `tests/import-phase-3-ui-render.test.ts` | new-to-HEAD | `a6e65cf50819d95eb4aab8bda150bf510f22cbabe5e1d7dcfa027949bfa001e6` |
| `tests/import-phase-3-ui-state.test.ts` | new-to-HEAD | `0ab79873ec2e5e2d2a8ea1b6ea044a09fb592b14d0a85465ea7d0ea293e8445d` |
| `tests/trade-import-action.test.ts` | unchanged-from-HEAD | `306e064d168fc636619f946d7ee65064d2c64778be43ee2f74ac3ae80523d2bb` |
| `tests/trade-import-ux.test.ts` | unchanged-from-HEAD | `204ce266018bc8be3227a9483eca8fdf200eea4120a7296fb1c9af5881897323` |
| `tests/trade-import.test.ts` | unchanged-from-HEAD | `5f54210e6e2c58e21ff26fb6b502007b9accc1831447edabae5c19f989dd0193` |

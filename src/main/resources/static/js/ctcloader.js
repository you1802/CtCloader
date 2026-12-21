/*
以下はHTMLを読み込み後に呼ばれる
 */
$(function () {
     'use strict';

    //ヘッダーにあるcsrfトークン用ヘッダーを取得
    const csrfHeader = document.querySelector('meta[name="_csrf_header"]').getAttribute('content');

    //csrfトークンを取得する関数
    function getCsrfToken() {
        return $("meta[name='_csrf']").attr("content");
    }

    /*
    テーブル関係
     */
    //テーブル自体の設定
    const table = new DataTable("#files-table", {
        language: {
            url: "https://cdn.datatables.net/plug-ins/3.0.1/i18n/ja.json",
        },
        order: [], // 初期ソートを無効化
        autoWidth: false,
        columnDefs: [
            {width: 25, targets: 0},
            {className: "text-center", targets: 1},
            {width: 20, targets: 2},
            {width: 90, targets: 3},
            {width: 175, targets: [4, 5]},
            {searchable: false, targets: [0, 2, 3, 4, 5]}
        ],
        ajax: {
            url: "/api/forum-file-details.json",
            dataSrc: ""
        },
        columns: [
            {
                data: "owned", render: function (data) {
                    if (data) {
                        return `<span class="badge text-bg-info p-1 d-inline-block" title="あなたがアップロードしたファイルです">👤</span>`;
                    } else {
                        return "";
                    }
                }},
            {
                data: "filename", title: "ファイル名", render: function (data, type, row) {
                    if (type === "display") {
                        const $wrapper = $("<div>", {class: "d-flex filename-container align-items-center w-100 min-w-0"});
                        const $button = $("<button>", {type: "button", class: "btn btn-link filename text-decoration-none p-0 text-truncate", title: data, text: data, on: {click: function() {openFileDetailModal(row)}}});
                        return $wrapper.append($button)[0];
                    }
                    return data;
                }},
            {
                data: "downloadLocked", render: function (data) {
                    if (data) {
                        return `<i class="bi bi-file-earmark-lock2" title="要パスワード"></i>`;
                    } else {
                        return "";
                    }
                }},
            {
                data: "size", title: "サイズ", render: function (data, type) {
                    if (type === "display") {
                        return formatBytes(data);
                    }
                    return data;
                }},
            {data: "uploadDate", title: "アップロード日時"},
            {data: "lastDownloadDate", title: "最終ダウンロード日時", render: function (data, type, row) {
                    return row.uploadDate === data ? "" : data;
                }},
        ]
    });

    //テーブル更新用関数
    function tableRefresh() {
        table.ajax.reload();
    }

    // 自分のファイルのみ表示する処理
    let onlyOwned = false;

    DataTable.ext.search.push(function (settings, data, dataIndex) {
        if (!onlyOwned) return true;
        return Boolean(settings.aoData[dataIndex]?._aData?.owned);  // ownedの値を返す
    });

    /**
     * 与えられたbytesを見やすい形にする(1 KBなど)
     * decimalsは小数点以下何位まで表示するか、デフォルトは2桁
     * @param bytes 変換したい数
     * @param decimals 小数点以下何位まで表示するか
     * @returns {string} 変換後の文字列
     */
    function formatBytes(bytes, decimals = 2) {
        if (bytes === 0) return "0 Byte"; //0のときは0byte
        const k = 1024;　//1キロバイト
        const i = Math.floor( //与えられた数以下の整数を返す
            Math.log(bytes) / Math.log(k)); //分母の対数の底を何乗したら分子の対数の底になるか
        const sizes = ["Bytes", "KB", "MB", "GB", "TB"]; //iが0ならbytes,1ならKB...
        return parseFloat((bytes / Math.pow(k, i)) //bytesをkのi乗でわる
                .toFixed(decimals)) //小数点以下を設定どおりに切り捨て
            + ' ' + sizes[i]; //サイズの文字を追加
    }

    /*
    ファイルのダウンロードとアップロード関係
     */
    const $fileControlModal = $("#fileControlModal");
    const $fileID = $("#fileID");
    const $fileControlModalTitle = $("#fileControlModalTitle");
    const $fileControlExecuteButton = $("#fileControlExecuteButton");
    const $fileControlPassword = $("#fileControlPassword");
    const $fileDetailModal = $("#fileDetailModal");
    const $fileDetailHeader = $("#fileDetailHeader");
    const $fileDetailSize = $("#fileDetailSize");
    const $fileDetailDownloadCount = $("#fileDetailDownloadCount");
    const $fileDetailUploadDate = $("#fileDetailUploadDate");
    const $fileDetailLastDownloadDate = $("#fileDetailLastDownloadDate");
    const $fileDetailComment = $("#fileDetailComment");
    const $fileDetailDeleteBtn = $("#fileDetailDeleteBtn");
    const $fileDetailReportBtn = $("#fileDetailReportBtn");
    const $fileDetailTransferBtn = $("#fileDetailTransferBtn");
    const $fileDetailDownloadBtn = $("#fileDetailDownloadBtn");
    const $fileDetailLockIcon = $("#fileDetailLockIcon");
    const $fileDetailDownloadIcon = $("#fileDetailDownloadIcon");
    const $fileControlText = $("#fileControlText");
    const $fileControlForm = $("#fileControlForm");
    const $fileReportModal = $("#fileReportModal");
    const $fileReportForm = $("#fileReportForm");
    const $fileReportBtn = $("#fileReportBtn");
    const $fileReportCloseBtn = $("#fileReportCloseBtn");
    const $fileTransferModal = $("#fileTransferModal");
    const $fileTransferForm = $("#fileTransferForm");
    const $fileTransferCopyBtn = $("#fileTransferCopyBtn");


    // 処理重複防止用フラグ　（各処理の最初にtrueにし、最後にfalseにする）
    let isProcessing = false;

    /**
     * （主にボタンの）リスナー関数に対する処理重複防止用ラッパー関数
     * @param fn リスナー関数
     * @returns {function(...[*]): *} リスナーに処理済み関数を返す
     */
    function duplicationPrevention(fn) {
        return function (...args) {
            if (isProcessing) return;

            isProcessing = true;
            const $btn = $(this);
            $btn.prop("disabled", true);
            spinner.show();

            let fnToRtn;
            try {
                fnToRtn = fn.apply(this, args); // リスナー関数実行
            } catch (e) {
                isProcessing = false;
                $btn.prop("disabled", false);
                spinner.hide();
            }

            // 関数中の処理ごとに分岐
            if (fnToRtn && typeof fnToRtn.always === "function") {
                fnToRtn.always(function () {
                    isProcessing = false;
                    $btn.prop("disabled", false);
                    spinner.hide();
                });
            } else {
                isProcessing = false;
                $btn.prop("disabled", false);
                spinner.hide();
            }

            return fnToRtn;
        };
    }

    /* ファイル詳細モーダル表示用関数 */
    window.openFileDetailModal = function(row) {
        if (isProcessing) return;  // 既に処理中なら何もしない
        spinner.show();
        isProcessing = true;
        const modalInstance = bootstrap.Modal.getOrCreateInstance($fileDetailModal[0]);
        // ヘッダー
        const ownedIcon = row.owned ? '<span class="badge text-bg-info p-1 d-inline-block me-2" title="あなたがアップロードしたファイルです">👤</span>' : '';
        const safeFilename = DataTable.render.text().display(row.filename); // エスケープ処理
        $fileDetailHeader.html(`${ownedIcon}${safeFilename}`);

        // ボディ
        $fileDetailSize.text(formatBytes(row.size));
        $fileDetailUploadDate.text(row.uploadDate);
        $fileDetailLastDownloadDate.text(row.uploadDate === row.lastDownloadDate ? "-" : row.lastDownloadDate);


        // フッター
        // 問題を報告ボタン
        $fileDetailReportBtn.off().on("click", function () {
            modalInstance.hide();
            fileReportModal(row);
        })

        // 削除ボタン
        $fileDetailDeleteBtn.off().on("click", function () {
            modalInstance.hide();
            fileDeleteModal(row);
        })

        // 転送ボタン
        if (row.owned) {
            $fileDetailTransferBtn.removeClass("d-none");
            $fileDetailTransferBtn.off().on("click", function () {
                modalInstance.hide();
                fileTransferModal(row);
            })
        } else {
            $fileDetailTransferBtn.addClass("d-none");
        }

        // ダウンロードボタン
        if (row.downloadLocked) {
            $fileDetailDownloadIcon.addClass("d-none");
            $fileDetailLockIcon.removeClass("d-none");
        } else {
            $fileDetailDownloadIcon.removeClass("d-none");
            $fileDetailLockIcon.addClass("d-none");
        }
        $fileDetailDownloadBtn.off().on("click", function () {
            modalInstance.hide();
            lockedFileDownloadModal(row);
        })
        // 通信処理
        $.getJSON(`/api/target-file-detail?fileID=${row.fileID}`)
            .done(function (data) {
                if (!data) {
                    showToast("このファイルは表示できません", "danger");
                    return;
                }
                $fileDetailComment.text(data.comment);
                $fileDetailDownloadCount.text(data.downloadCount + " 回");

                modalInstance.show();
            })
            .fail(handlingAjaxFailErrors)
            .always(function () {
                spinner.hide();
                isProcessing = false;
            });
    };

    //ファイルのダウンロードまたはアップロードのパスワード入力用モーダルのイベントリスナー
    $fileControlModal.on("hidden.bs.modal", function () {
        $fileControlPassword.val("");
    })

    // 問題を報告モーダルを呼び出す
    function fileReportModal(row) {

        $fileReportForm.val("");
        $fileReportBtn.off().on("click", duplicationPrevention(function () {
            return  $.ajax({
                url: "/api/file_report",
                method: "POST",
                dataType: "json",
                data: { fileID: row.fileID, comment: $fileReportForm.val() },
            }).done(function (data) {
                showToast(data.message, "success");
                $fileReportCloseBtn.trigger("click");
            }).fail(handlingAjaxFailErrors);
        }));
        $fileReportModal.modal("show");
    }

    // ファイル転送モーダルを呼び出す
    function fileTransferModal(row) {
        spinner.show();

        $.ajax({
            url: "/api/transfer",
            method: "POST",
            dataType: "json",
            data: {fileID: row.fileID},
        }).done(function (data) {
            if (data.code === 200) {
                $fileTransferForm.val(data.URL);
                $fileTransferModal.modal("show");
            } else if (data.code === 401) {
                showToast(data.message, "danger");
            }
        }).fail(handlingAjaxFailErrors)
            .always(function () {
                spinner.hide();
            })
    }
    // htmlで登録
    window.copyBtnlistener = async function() {
        try {
            await navigator.clipboard.writeText($fileTransferForm.val());
            showToast("コピーしました", "success");
        } catch (e) {
            showToast("コピーに失敗しました", "danger");
        }
    }

    //ファイル削除用モーダルを呼び出す
    function fileDeleteModal(row) {
        if (row.owned) {
            $fileControlForm.addClass("d-none");
            $fileControlText.text("このファイルを削除しますか？").removeClass("d-none");
        } else {
            $fileControlForm.removeClass("d-none");
            $fileControlText.addClass("d-none");
        }
        $fileID.val(row.fileID);
        $fileControlModalTitle.text("ファイルの削除");
        $fileControlExecuteButton.text("削除").removeClass("btn-primary").addClass("btn-danger").off().on("click", function () {
            deleteFile($fileID.val(), $fileControlPassword.val());
        })
        $fileControlModal.modal("show");
    }

    //パスワードロックされたファイルダウンロード用モーダルを呼び出す
    function lockedFileDownloadModal(row) {
        if (!row.downloadLocked || row.owned) {
            $fileControlForm.addClass("d-none");
            $fileControlText.text("このファイルをダウンロードしますか？").removeClass("d-none");
        } else {
            $fileControlForm.removeClass("d-none");
            $fileControlText.addClass("d-none");
        }
        $fileID.val(row.fileID);
        $fileControlModalTitle.text("ファイルのダウンロード");
        $fileControlExecuteButton.text("ダウンロード").removeClass("btn-danger").addClass("btn-primary").off().on("click", function () {
            downloadFile($fileID.val(), $fileControlPassword.val());
        })
        $fileControlModal.modal("show");
    }

    /**
     * パスワードが一致する場合、サーバー側からワンタイムトークンを受け取りファイルをダウンロードする
     * @param fileID ダウンロードするファイル名
     * @param fileControlPassword ダウンロードするファイルのパスワード
     */
    function downloadFile(fileID, fileControlPassword) {
        $.ajax({
            url: "/api/download/auth",
            type: "POST",
            dataType: "json",
            data: {
                fileID: fileID,
                fileControlPassword: fileControlPassword
            }
        }).done(function (data) {
            if (data.code === 200) {
                window.location.href = `/api/download?fileID=${encodeURIComponent(fileID)}&token=${encodeURIComponent(data.token)}`;
                tableRefresh();
            } else {
                showToast(data.message, "danger");
            }
        }).fail(handlingAjaxFailErrors)
    }

    /**
     * ファイル削除用関数
     * @param fileID 削除するファイルid
     * @param fileControlPassword 削除用パスワード
     */
    function deleteFile(fileID, fileControlPassword) {
        spinner.show();
        $.ajax({
            url: "/api/delete",
            type: "POST",
            dataType: 'json',
            data: {
                fileID: fileID,
                fileControlPassword: fileControlPassword
            }
        }).done(function (data) {
            if (data.code === 200) {
                showToast(data.message, "success");
            } else {
                showToast(data.message, "danger");
            }
            tableRefresh();
            capacityBarUpdate();
        }).fail(handlingAjaxFailErrors)
            .always(function () {
                spinner.hide();
            })
    }

    /**
     * トースト表示用関数
     * @param msg 表示するメッセージ
     * @param type メッセージのタイプ(success,danger,warning,info,dark)
     */
    function showToast(msg, type) {
        const container = document.getElementById('toastContainer');

        const toast = document.createElement('div');
        toast.className = `toast align-items-center text-bg-${type} border-0`;
        toast.setAttribute("role", "alert");
        toast.setAttribute("aria-live", "assertive");
        toast.setAttribute("aria-atomic", "true");
        toast.innerHTML = `
    <div class="toast-header">
    <div class="me-auto">告知</div>
    <button type="button" class="btn-close" data-bs-dismiss="toast" aria-label="Close"></button>
    </div>
    <div class="d-flex">
    <div class="toast-body"></div>
    </div>
    `;
        toast.querySelector(".toast-body").textContent = msg;

        container.appendChild(toast);

        const bootstrapToast = new bootstrap.Toast(toast, {
            delay: 3000
        });
        bootstrapToast.show();

        toast.addEventListener("hidden.bs.toast", function () {
            toast.remove();
        })
    }

    //GET以外のすべてのajaxのヘッダーにcsrfトークンを入れる
    $(document).ajaxSend(function (event, xhr, settings) {
        if (settings.type !== "GET") {
            xhr.setRequestHeader(csrfHeader, `${getCsrfToken()}`);
        }
    });

    /*
    アップローダーの設定
     */
    const $uploadModal = $("#uploadModal");

    const $uploadComment = $("#uploadComment");

    const $setDeletePasswordGroup = $("#setDeletePasswordGroup");
    const $setDeletePassword = $("#setDeletePassword");
    const $setDeletePassword_div = $("#setDeletePassword_div");
    const $confirmSetDeletePassword = $("#confirmSetDeletePassword");

    const $downloadPasswordEnabled = $("#downloadPasswordEnabled");
    const $downloadPasswordEnabledLabel = $("#downloadPasswordEnabledLabel");
    const $visibleSetting = $("#visibleSetting");
    const $visibleSettingLabel = $("#visibleSettingLabel");

    const $setDownloadPasswordGroup = $("#setDownloadPasswordGroup");
    const $setDownloadPassword = $("#setDownloadPassword");
    const $setDownloadPassword_div = $("#setDownloadPassword_div");
    const $confirmSetDownloadPassword = $("#confirmSetDownloadPassword");

    const $uploadButton = $("#uploadButton");
    const $uploadModalCloseButtonHeader = $("#uploadModalCloseButtonHeader");
    const $uploadModalCloseButtonFooter = $("#uploadModalCloseButtonFooter");

    const {Uppy, Dashboard, Tus} = window.Uppy;
    const ja_JP = window.Uppy.locales.ja_JP;
    const uppy = new Uppy({
        locale: ja_JP, //日本語化
        onBeforeUpload: (files) => { //ファイルにパスワードなどのメタ情報を付与する
            Object.keys(files).forEach(fileId => {
                files[fileId].meta.downloadPassword = $setDownloadPassword.val();
                files[fileId].meta.deletePassword = $setDeletePassword.val();
                files[fileId].meta.downloadPasswordEnabled = $downloadPasswordEnabled.prop("checked");
                files[fileId].meta.visibleSetting = $visibleSetting.prop("checked");
                files[fileId].meta.comment = $uploadComment.val();
            })
        },
        restrictions: {
            maxFileSize: 5 * 1024 * 1024 * 1024, //1ファイルサイズ上限(5G)
            maxNumberOfFiles: 1 //最大ファイル数(1)
        }
    })
        .use(Dashboard, {
            target: "#uploader",
            inline: true,
            hideUploadButton: true,
            doneButtonHandler: () => { //doneボタンを押したときモーダルを閉じる
                $uploadModal.modal("hide");
            }
        })
        .use(Tus, { //Tusプロトコルを指定
            endpoint: "/api/upload", //エンドポイントの指定
            headers: () => {
                return  {[csrfHeader]: getCsrfToken()}
            }
        });

    //アップロード用関数
    function uploadFile() {
        uppy.upload()
    }

    //ファイルが追加か削除された時,ボタンのオンオフの判定を行う
    uppy.on("file-added", switchUploadButton)
    uppy.on("file-removed", switchUploadButton)

    //アップロード完了またはエラー時にモーダルを閉じるボタンをアクティブに
    uppy.on("complete", () => {
        $uploadModalCloseButtonHeader.prop("disabled", false);
        $uploadModalCloseButtonFooter.prop("disabled", false);
        capacityBarUpdate();
    });
    uppy.on("error", () => {
        $uploadModalCloseButtonHeader.prop("disabled", false);
        $uploadModalCloseButtonFooter.prop("disabled", false);
    });

    /*
    アップロードモーダルのUI関係
     */

    //不可視設定のチェック時の処理
    $visibleSetting.on("change", function () {
        if ($visibleSetting.prop("checked")) {
            $setDownloadPasswordGroup.addClass("d-none");
            $setDeletePasswordGroup.addClass("d-none");
            $downloadPasswordEnabled.addClass("is-readonly");
            $downloadPasswordEnabledLabel.addClass("is-readonly");
        } else {
            if (!isUserLoggedIn) $setDeletePasswordGroup.removeClass("d-none");
            $downloadPasswordEnabled.removeClass("is-readonly");
            $downloadPasswordEnabledLabel.removeClass("is-readonly");
            if ($downloadPasswordEnabled.prop("checked")) {
                $setDownloadPasswordGroup.removeClass("d-none");
            }
        }
        switchUploadButton();
    })

    //以下削除用パスワードのバリデーションチェック
    $setDeletePassword
        .on("focus", function () {
        $setDeletePassword_div.removeClass("was-validated");
        $confirmSetDeletePassword.removeClass("is-valid is-invalid");
        })
        .on("blur", function () {
        $setDeletePassword_div.addClass("was-validated");
        confirmSetDeletePasswordIsValid();
        switchUploadButton();
    });

    $confirmSetDeletePassword
    .on("focus", function () {
        $confirmSetDeletePassword.removeClass("is-valid is-invalid");
    }).on("blur", function () {
        confirmSetDeletePasswordIsValid();
        switchUploadButton();
    });

    //確認用パスワードの整合性チェック
    function confirmSetDeletePasswordIsValid() {
        if (!$confirmSetDeletePassword.val()) return;
        if ($setDeletePassword.val() === $confirmSetDeletePassword.val()) {
            $confirmSetDeletePassword.removeClass("is-invalid").addClass("is-valid");
        } else {
            $confirmSetDeletePassword.removeClass("is-valid").addClass("is-invalid");
        }
    }

    //ダウンロード用パスワードを入力するかのチェックボックス
    $downloadPasswordEnabled.on("change", function () {
        if ($downloadPasswordEnabled.prop("checked")) {
            $setDownloadPasswordGroup.removeClass("d-none");
        } else {
            $setDownloadPasswordGroup.addClass("d-none");
        }
        switchUploadButton();
    });

    //ダウンロード用パスワードのバリデーション
    $setDownloadPassword.on("focus", function () {
        $setDownloadPassword_div.removeClass("was-validated");
        $confirmSetDownloadPassword.removeClass("is-invalid is-valid");
    }).on("blur", function () {
        $setDownloadPassword_div.addClass("was-validated");
        confirmSetDownloadPasswordIsValid();
        switchUploadButton();
    });

    //確認用パスワードの整合性チェック
    $confirmSetDownloadPassword.on("focus", function () {
        $confirmSetDownloadPassword.removeClass("is-invalid is-valid");
    }).on("blur", function () {
        confirmSetDownloadPasswordIsValid();
        switchUploadButton();
    });

    //確認用パスワードの整合性チェック
    function confirmSetDownloadPasswordIsValid() {
        if (!$confirmSetDownloadPassword.val()) return;
        if ($setDownloadPassword.val() === $confirmSetDownloadPassword.val()) {
            $confirmSetDownloadPassword.removeClass("is-invalid").addClass("is-valid");
        } else {
            $confirmSetDownloadPassword.removeClass("is-valid").addClass("is-invalid");
        }
    }

    //アップロードボタンが有効か無効か切り替え
    function switchUploadButton() {
        const {totalProgress} = uppy.getState();
        if (totalProgress > 0) return; //アップロード中かアップロード完了時は処理しない

        if (uppy.getFiles().length === 0) { //アップロードするファイルがない場合は無効に
            $uploadButton.prop("disabled", true);
            return;
        }

        if ($visibleSetting.prop("checked")) { //不可視設定ONの場合は有効に
            $uploadButton.prop("disabled", false);
            return;
        }

        // ログイン中、または削除パスワードのバリデーションが通っているか判定
        const isDeletePasswordValid = isUserLoggedIn || ($setDeletePassword[0].checkValidity() && $confirmSetDeletePassword.hasClass("is-valid"));
        // ダウンロードパスワード設定時のバリデーション判定
        const isDownloadPasswordValid = !$downloadPasswordEnabled.prop("checked") || ($setDownloadPassword[0].checkValidity() && $confirmSetDownloadPassword.hasClass("is-valid"));
        // 両方の条件を満たせばボタンを有効に
        $uploadButton.prop("disabled", !(isDeletePasswordValid && isDownloadPasswordValid));

        if ($downloadPasswordEnabled.prop("checked")) { //ダウンロードパスワードを設定する場合は,削除バスと一緒にバリデーションチェックし通れば有効に
            if ($setDeletePassword[0].checkValidity() && $confirmSetDeletePassword.hasClass("is-valid") && $setDownloadPassword[0].checkValidity() && $confirmSetDownloadPassword.hasClass("is-valid")) {
                $uploadButton.prop("disabled", false);
            } else {
                $uploadButton.prop("disabled", true);
            }
        } else { //ダウンロードパスワードを設定しない場合は,削除パスのみバリデーションチェック
            if ($setDeletePassword[0].checkValidity() && $confirmSetDeletePassword.hasClass("is-valid")) {
                $uploadButton.prop("disabled", false);
            } else {
                $uploadButton.prop("disabled", true);
            }
        }
    }

    //アップロードボタンを押したとき条件を満たしていればアップロードし、パスワードを編集不可にする
    $uploadButton.on("click", function () {
        if (!$visibleSetting.prop("checked")) { //不可視設定オフの場合
            //共通のバリデーションチェック(非ログイン時かつファイルが存在しダウンロードパスワードが有効かどうか)
            if (!isUserLoggedIn) {
                if (!(uppy.getFiles().length > 0 && $setDeletePassword[0].checkValidity() && $confirmSetDeletePassword.hasClass("is-valid"))) return;
            }
            //ダウンロードパスワードを設定してる場合のバリデーション
            if ($downloadPasswordEnabled.prop("checked")) {
                if (!($setDownloadPassword[0].checkValidity() && $confirmSetDownloadPassword.hasClass("is-valid"))) return;
            }
        }

        //フォームを編集不可に
        $uploadComment.prop("readOnly", true);

        $setDeletePassword.prop("readOnly", true).addClass("is-valid");
        $confirmSetDeletePassword.prop("readOnly", true);

        $visibleSetting.addClass("is-readonly");
        $visibleSettingLabel.addClass("is-readonly");
        $downloadPasswordEnabled.addClass("is-readonly");
        $downloadPasswordEnabledLabel.addClass("is-readonly");

        $uploadButton.prop("disabled", true);
        $uploadModalCloseButtonHeader.prop("disabled", true);
        $uploadModalCloseButtonFooter.prop("disabled", true);

        $setDownloadPassword.prop("readOnly", true).addClass("is-valid");
        $confirmSetDownloadPassword.prop("readOnly", true);

        //アップロード実行
        uploadFile();
    });

    //アップロードモーダルが閉じられた時,アップロード中でないのならモーダル内の情報をリセットしテーブルを更新する
    $uploadModal.on("hidden.bs.modal", function () {
        if (Object.keys(uppy.getState().currentUploads).length > 0) return

        uppy.clear();

        $("#uploadForm")[0].reset();

        $uploadComment.prop("readOnly", false);

        $confirmSetDeletePassword.removeClass("is-valid is-invalid").prop("readOnly", false);
        $setDeletePassword.removeClass("is-valid").prop("readOnly", false);
        $setDeletePassword_div.removeClass("was-validated");

        $visibleSetting.removeClass("is-readonly");
        $visibleSettingLabel.removeClass("is-readonly");
        $downloadPasswordEnabled.removeClass("is-readonly");
        $downloadPasswordEnabledLabel.removeClass("is-readonly");
        $setDownloadPasswordGroup.addClass("d-none");
        // ログイン中なら隠したままにし、非ログイン時のみ表示する
        if (isUserLoggedIn) {
            $setDeletePasswordGroup.addClass("d-none");
        } else {
            $setDeletePasswordGroup.removeClass("d-none");
        }

        $setDownloadPassword.removeClass("is-valid").prop("readOnly", false);
        $confirmSetDownloadPassword.removeClass("is-valid is-invalid").prop("readOnly", false);
        $setDownloadPassword_div.removeClass("was-validated");

        tableRefresh();
    });

    /*
    ユーザー登録関係
     */

    const $loggedIn = $("#loggedIn");
    const $notLoggedIn = $("#notLoggedIn");
    const $userName = $("#userName");
    const $userPassword = $("#userPassword");
    const $confirmUserPassword = $("#confirmUserPassword");
    const $registerExecuteButton = $("#registerExecuteButton");
    const $userNameInfo = $("#userNameInfo");
    const $registerModal = $("#registerModal");
    const $registerForm = $("#registerForm");
    const $loginUserName = $("#loginUserName");
    const $registrationButton = $("#registrationButton");
    const $impossibleRegistrationButton = $("#impossibleRegistrationButton");
    const $loginExecuteButton = $("#loginExecuteButton");
    const $loginUserPassword = $("#loginUserPassword")
    const $loginModal = $("#loginModal");
    const $loginForm = $("#loginForm");
    const $loginButton = $("#loginButton");
    const $logoutButton = $("#logoutButton");
    const $logoutModal = $("#logoutModal");
    const $logoutExecuteButton = $("#logoutExecuteButton");
    const $userMenuButton = $("#userMenuButton");
    const $userMenu = $("#userMenu");
    const $loadingSpinner = $("#loadingSpinner");
    const $serverRemainingCapacity = $("#serverRemainingCapacity");
    const $serverUsage = $("#serverUsage");
    const $userRemainingCapacity = $("#userRemainingCapacity");
    const $userUsage = $("#userUsage");
    const $userProgressBarArea = $("#userProgressBarArea");
    const $serverProgressBar = $("#serverProgressBar");
    const $userProgressBar = $("#userProgressBar");
    const $myFileCheckbox = $("#myFileCheckbox");
    const $loginHistoryBtn = $("#loginHistoryBtn");
    const $loginHistoryModal = $("#loginHistoryModal");
    const $loginHistoryTable = $("#loginHistoryTable");
    const $loginHistoryAlert = $("#loginHistoryAlert");
    const $passwordChangeBtn = $("#passwordChangeBtn");
    const $changePasswordForm = $("#changePasswordForm");
    const $changePasswordSubmitBtn = $("#changePasswordSubmitBtn");
    const $oldPassword = $("#oldPassword");
    const $newPassword = $("#newPassword");
    const $confirmNewPassword = $("#confirmNewPassword");
    const $changePasswordModal = $("#changePasswordModal");
    const $deleteAccountExecuteButton = $("#deleteAccountExecuteButton");
    const $deleteAccountModal = $("#deleteAccountModal");


    //ログイン状態による表示の切替
    let isUserLoggedIn = false; //  ログイン状態フラグ
    /**
     * ナビバー他の表示を変更
     * @param isLoggedIn ログイン状態(true:ログイン済み false:未ログイン)
     * @param name ユーザー名の文字列(ログアウト時は無しでいい)
     */
    function changeLoginStatus(isLoggedIn, name) {
        isUserLoggedIn = isLoggedIn;
        if (isLoggedIn) {
            // ログイン時処理
            $notLoggedIn.addClass("d-none");
            $loggedIn.removeClass("d-none");
            $userMenuButton.text("👤" + name + " ▾");
            $visibleSetting.removeClass("is-readonly");
            $visibleSettingLabel.removeClass("is-readonly");
            $setDeletePasswordGroup.addClass("d-none");
        } else {
            // 非ログイン時処理
            spinner.show();
            $.getJSON("/api/enable_create_account") // ユーザー登録の可否による処理
                .done(function (data) {
                    if (data.enable) {
                        $registrationButton.removeClass("d-none");
                        $impossibleRegistrationButton.addClass("d-none");
                    } else {
                        $registrationButton.addClass("d-none");
                        $impossibleRegistrationButton.removeClass("d-none");
                    }
                }).fail(handlingAjaxFailErrors)
                .always(function () {
                    spinner.hide();
                });
            $notLoggedIn.removeClass("d-none");
            $loggedIn.addClass("d-none");
            $visibleSetting.addClass("is-readonly");
            $visibleSettingLabel.addClass("is-readonly");
            $setDeletePasswordGroup.removeClass("d-none");
            $myFileCheckbox.prop("checked", false).trigger("change", true);
            bootstrap.Collapse.getOrCreateInstance("#userMenu", {toggle: false}).hide();
        }
    }
    //ページ読み込み時初回判定
    $.getJSON("/api/user")
        .done(function (json) {
            if (json.user === "ゲスト") {
                changeLoginStatus(false);
            } else {
                changeLoginStatus(true, json.user);
            }
        }).fail(function () {
            window.alert("通信エラー、ページを更新してください。");
    });

    $userMenu.on("shown.bs.collapse", function () {
        $userMenuButton.text($userMenuButton.text().slice(0, -1) + "▴");
    });
    $userMenu.on("hidden.bs.collapse", function () {
        $userMenuButton.text($userMenuButton.text().slice(0, -1) + "▾");
    });

    //ユーザー登録モーダルのバリデーション系
    $registerForm.on("submit", function (ev) {
        ev.preventDefault(); //通常の送信処理停止
        spinner.show();

        //バリに通らなかったらクラス付けて終了
        if (!this.checkValidity()) {
            $registerForm.addClass("was-validated");
            return;
        }
        //バリに通った場合
        $registerForm.addClass("was-validated");
        $registerExecuteButton.prop("disabled", true);  //通信中、ボタン無効

        $.ajax({
            url: "/api/register",
            method: "POST",
            dataType: "json",
            data: {
                username: $userName.val(),
                password: $userPassword.val()
            }
        }).done(function (data) {
            if (data.code === 200) {
                showToast(data.message, "info");
                loginProcess($userName.val(), $userPassword.val()); //そのままログイン
                $registerModal.modal("hide");
            }  else {
                showToast(data.message, "danger");
            }
        }).fail(handlingAjaxFailErrors)
            .always(function () {
                $registerExecuteButton.prop("disabled", false);
                spinner.hide();
            });
    });

    //ユーザー名入力検証
    $userName.on("blur", function () {
        const userName = $userName.val().trim();
        const inputEl = $userName[0];   //生のDOM要素を取得（setCustomValidity用）
        //再判定用にエラークリア
        inputEl.setCustomValidity("");
        $userNameInfo.text("");

        if ($userName.is(":invalid")) {
            $userNameInfo.text("入力内容に誤りがあります。半角で正しく入力されているかご確認ください。");
            return;
        }
        if (userName === "") return;
        $registerExecuteButton.prop("disabled", true);  //通信の間、ボタン無効
        spinner.show();

        $.getJSON("/api/user_name_exists", {username: userName})
            .done(function (json) {
                if (json.exists) {
                    inputEl.setCustomValidity("ユーザー名重複");
                    $userNameInfo.text("このユーザー名は既に存在します");
                    $userName.addClass("is-invalid");
                } else {
                    inputEl.setCustomValidity("");
                    $userName.removeClass("is-invalid");
                }
            }).always(function () {
                $registerExecuteButton.prop("disabled", false);
                spinner.hide();
            });
    });
    //ユーザー名入力時に判定をクリア
    $userName.on("input", function () {
        this.setCustomValidity("");
        $userName.removeClass("is-invalid");
        $userNameInfo.text("");
    });
    //パスワードダブルチェック
    function checkConfirmPassword() {
        const password = $userPassword.val();
        const confirmPassword = $confirmUserPassword.val();
        const conPassInputEl = $confirmUserPassword[0]; //生DOM取得
        //どちらかが空ならチェックしない
        if (password === "" || confirmPassword === "") {
            conPassInputEl.setCustomValidity("");
            $confirmUserPassword.removeClass("is-invalid");
            return;
        }
        if (password !== confirmPassword) {
            conPassInputEl.setCustomValidity("エラー");
            $confirmUserPassword.addClass("is-invalid");
        } else {
            conPassInputEl.setCustomValidity("");
            $confirmUserPassword.removeClass("is-invalid");
        }
    }
    $userPassword.on("input blur", checkConfirmPassword);
    $confirmUserPassword.on("input blur", checkConfirmPassword);

    //ユーザー登録モーダルを閉じたときフォームをリセットする
    $registerModal.on("hidden.bs.modal", function () {
        $registerForm[0].reset();
        $registerForm.removeClass("was-validated");
        $registerForm.find(".form-control").removeClass("is-invalid");
        $userNameInfo.text("エラー");
    });


    //ログイン実行ボタンのリスナー
    $loginForm.on("submit", function (e) {
        //デフォルト挙動停止
        e.preventDefault();

        $loginForm.addClass("was-validated");
        if (this.checkValidity()) loginProcess(); //バリに通った場合
    });

    /**
     * ログイン処理　ログインフォーム以外からの呼び出し時、引数必須
     * @param userName 文字列
     * @param password 文字列
     */
    function loginProcess(userName, password) {
        const name = userName || $loginUserName.val();
        const pass = password || $loginUserPassword.val();
        $loginExecuteButton.prop("disabled", true);  //通信中、ボタン無効
        spinner.show();

        $.ajax({
            url: "/api/login",
            method: "POST",
            data: {
                username: name,
                password: pass
            }
        }).done(function (data) {
            if (data.code === 200) {
                $("meta[name='_csrf']").attr("content", data.csrfToken);
                changeLoginStatus(true, name);
                showToast("ログインに成功しました", "info");
                $loginModal.modal("hide");
                tableRefresh();
                capacityBarUpdate();
            } else {
                const errorMsg = userName ? "自動ログインに失敗しました。ログイン画面からお試しください。" : "ユーザー名またはパスワードが一致しません";  //呼び出し場所によって文言変更
                showToast(errorMsg, "danger");
            }
        }).fail(handlingAjaxFailErrors)
            .always(function () {
                $loginExecuteButton.prop("disabled", false);
                spinner.hide();
            });
    }
    //ログインモーダルを閉じたときフォームをリセット
    $loginModal.on("hidden.bs.modal", function () {
        $loginForm[0].reset();
        $loginForm.removeClass("was-validated");
    });


    /* マイファイルボタンのリスナー */
    $myFileCheckbox.on("change", function (ev, isNoRefresh) {
        const checked = $myFileCheckbox.is(":checked");
        onlyOwned = checked;

        // 外見調整
        $myFileCheckbox
            .closest("label")
            .toggleClass("btn-outline-info", !checked)
            .toggleClass("btn-info", checked);

        if (!isNoRefresh) tableRefresh();
    });

    /* ログイン履歴ボタンの処理 */
    function escapeHtml(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function formatLoginAt(loginAt) {
        if (!loginAt) return "-";
        return String(loginAt).replace("T", " ").slice(0, 19);
    }

    function renderRows(list) {
        const rows = Array.isArray(list) ? list.slice(0, 10) : [];

        if (rows.length === 0) {
            $loginHistoryAlert.removeClass("d-none");
            return;
        }

        const rowsHtml = rows.map(function (row, index) {
            const badgeHtml = row.success ? `<span class="badge text-bg-success">成功</span>` : `<span class="badge text-bg-danger">失敗</span>`;
            const ipClass = row.success ? "" : "text-danger";
            return `
        <tr>
          <td>${index + 1}</td>
          <td>${escapeHtml(formatLoginAt(row.loginAt))}</td>
          <td><span class="${ipClass}">${escapeHtml(row.ip)}</span></td>
          <td>${badgeHtml}</td>
        </tr>
      `;
        }).join("");

        $loginHistoryTable.html(rowsHtml);
    }

    $loginHistoryBtn.on("click", duplicationPrevention(function () {
        $loginHistoryAlert.addClass("d-none");

        return  $.getJSON("/user/api/login-history")
            .done(function (data) {
                renderRows(data);
                $loginHistoryModal.modal("show");
            }).fail(handlingAjaxFailErrors);
    }))


    /* パスワード変更モーダルの処理 */
    $changePasswordForm.on("submit", function (ev) {
        ev.preventDefault(); //通常の送信処理停止

        //バリに通らなかったらクラス付けて終了
        if (!this.checkValidity()) {
            $changePasswordForm.addClass("was-validated");
            return;
        }
        //バリに通った場合
        $changePasswordForm.addClass("was-validated");
        $changePasswordSubmitBtn.prop("disabled", true);  //通信中、ボタン無効
        spinner.show();

        $.ajax({
            url: "/user/api/password_change",
            method: "POST",
            dataType: "json",
            data: {
                oldPassword: $oldPassword.val(),
                newPassword: $newPassword.val()
            }
        }).done(function (data) {
            if (data.code === 200) {
                showToast(data.message, "info");
                $changePasswordModal.modal("hide");
            }  else {
                showToast(data.message, "danger");
            }
        }).fail(handlingAjaxFailErrors)
            .always(function () {
                $changePasswordSubmitBtn.prop("disabled", false);
                spinner.hide();
            });
    });

    // パスワードダブルチェック (CPM = changePasswordModal)
    function checkConfirmPasswordCPM() {
        const password = $newPassword.val();
        const confirmPassword = $confirmNewPassword.val();
        const conPassInputEl = $confirmNewPassword[0]; //生DOM取得
        //どちらかが空ならチェックしない
        if (password === "" || confirmPassword === "") {
            conPassInputEl.setCustomValidity("");
            $confirmNewPassword.removeClass("is-invalid");
            return;
        }
        if (password !== confirmPassword) {
            conPassInputEl.setCustomValidity("エラー");
            $confirmNewPassword.addClass("is-invalid");
        } else {
            conPassInputEl.setCustomValidity("");
            $confirmNewPassword.removeClass("is-invalid");
        }
    }
    $newPassword.on("input blur", checkConfirmPasswordCPM);
    $confirmNewPassword.on("input blur", checkConfirmPasswordCPM);

    //パスワード変更モーダルを閉じたときフォームをリセットする
    $changePasswordModal.on("hidden.bs.modal", function () {
        $changePasswordForm[0].reset();
        $changePasswordForm.removeClass("was-validated");
        $changePasswordForm.find(".form-control").removeClass("is-invalid");
    });


    // アカウント削除ボタンのリスナー
    $deleteAccountExecuteButton.on("click", duplicationPrevention(function () {
        return  $.ajax({
            url: "/user/api/delete_user",
            method: "POST",
            dataType: "json",
        }).done(function (data) {
            if (data.code === 200) {
                showToast(data.message, "info");
                $("meta[name='_csrf']").attr("content", data.csrfToken);
                changeLoginStatus(false);
                tableRefresh();
                $deleteAccountModal.modal("hide");
            } else {
                showToast("アカウントの削除に失敗しました", "warning");
            }
        }).fail(handlingAjaxFailErrors);
    }));


    // ログアウト実行ボタンのリスナー
    $logoutExecuteButton.on("click", duplicationPrevention(function () {
        return  $.ajax({
            url: "/api/logout",
            method: "POST",
            dataType: "json",
        }).done(function (data) {
            changeLoginStatus(false);
            $("meta[name='_csrf']").attr("content", data.csrfToken);
            tableRefresh();
            $logoutModal.modal("hide");
            showToast("ログアウトしました。", "info");
            capacityBarUpdate();
        }).fail(handlingAjaxFailErrors);
    }));

    /**
     * 通信エラー時処理　（ほかの処理がなければ.fail()に直入れ）
     * @param jqXHR
     * @param textStatus
     */
    function handlingAjaxFailErrors(jqXHR, textStatus) {
        if (textStatus === "abort") return showToast("キャンセルしました", "warning");
        if (textStatus === "timeout") return showToast("タイムアウトしました", "danger");
        if (textStatus === "parsererror") return showToast("レスポンスの解析に失敗しました", "danger");

        const status = jqXHR.status;
        if (status === 0) return showToast("通信できませんでした", "danger");
        if (status === 400) return showToast("リクエストが不正です", "danger");
        if (status === 401) {
            showToast("ログイン状態が切れました、再ログインしてください", "danger");
            changeLoginStatus(false);
            $loginModal.modal("show");
            return
        }
        if (status === 403) return showToast("アクセス権限がありません", "danger");
        if (status === 404) return showToast("アクセス先が見つかりません", "danger");
        if (status === 408) return showToast("タイムアウトしました", "danger");
        if (status === 409) return showToast("状態が競合しています、ページを更新してください", "danger");
        if (status === 418) return showToast("私はティーポットです", "warning");
        if (status === 429) return showToast("アクセスが制限されています", "danger");
        if (status === 500) return showToast("サーバーエラー", "danger");
        showToast("通信エラー :" + status + " " + textStatus, "danger");
    }

    //スピナー表示用関数
    const spinner = {
        show: function () {$loadingSpinner.removeClass("d-none");},
        hide: function () {$loadingSpinner.addClass("d-none");}
    };

    /**
     * バーの見た目を変更
     * @param $barElement バーの要素
     * @param ratio 容量の割合
     */
    function progressBarUpdate($barElement, ratio) {
        $barElement.css("width", ratio + "%");  //バーの幅を変更
        //バーの色を変更
        $barElement.removeClass("text-bg-primary text-bg-warning text-bg-danger");
        if (ratio <= 70) {
            $barElement.addClass("text-bg-primary");
        } else if (ratio <= 90) {
            $barElement.addClass("text-bg-warning");
        } else {
            $barElement.addClass("text-bg-danger");
        }
    }

    /**
     * サーバー容量バーを更新
     */
    function capacityBarUpdate() {
        $.getJSON("/api/all_filesize_info")
            .done(function (json) {
                //サーバー側
                const serverRatio = json.forumFileSize / json.forumFileSizeLimit * 100;
                progressBarUpdate($serverProgressBar, serverRatio);
                $serverRemainingCapacity.text(`空き: ${formatBytes(json.forumFileSizeLimit - json.forumFileSize)}`);   //バーのラベル部分
                $serverUsage.text(`${formatBytes(json.forumFileSize)} / ${formatBytes(json.forumFileSizeLimit)}`);    //バーの中の部分
                //ユーザー側
                if (json.userFileSize === -1) {
                    $userProgressBarArea.addClass("d-none");
                } else {
                    const userRatio = json.userFileSize / json.userFileSizeLimit * 100;
                    progressBarUpdate($userProgressBar, userRatio);
                    $userRemainingCapacity.text(`残り: ${formatBytes(json.userFileSizeLimit - json.userFileSize)}`);
                    $userUsage.text(`${formatBytes(json.userFileSize)} / ${formatBytes(json.userFileSizeLimit)}`);
                    $userProgressBarArea.removeClass("d-none");
                }
            }).fail(function () {
                showToast("通信エラー、ページを更新してください","danger");
        })
    }
    capacityBarUpdate();
});

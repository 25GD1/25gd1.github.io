// 关闭弹窗函数（复用）
function closeModal() {
    const modalOverlay = document.getElementById('modalOverlay');
    if (modalOverlay) {
        modalOverlay.style.display = 'none';
    }
}

// 页面加载完成后，统一绑定事件委托
document.addEventListener('DOMContentLoaded', function() {
    // 委托到 document，监听所有点击事件
    document.addEventListener('click', function(e) {
        const target = e.target;

        // --- 情况1：点击【显示弹窗按钮】（动态渲染的 showModalBtn）---
        if (
            target.id === 'showModalBtn' ||
            (target.closest && target.closest('#showModalBtn'))
        ) {
            e.preventDefault();
            const modalOverlay = document.getElementById('modalOverlay');
            if (modalOverlay) {
                modalOverlay.style.display = 'flex';
            }
        }

        // --- 情况2：点击【右上角关闭按钮】（closeModalBtn）---
        if (
            target.id === 'closeModalBtn' ||
            (target.closest && target.closest('#closeModalBtn'))
        ) {
            e.preventDefault();
            closeModal();
        }

        // --- 情况3：点击【底部关闭链接】（closeModalLink）---
        if (
            target.id === 'closeModalLink' ||
            (target.closest && target.closest('#closeModalLink'))
        ) {
            e.preventDefault();
            closeModal();
        }

        // --- 情况4：点击遮罩层空白区域关闭 ---
        // const modalOverlay = document.getElementById('modalOverlay');
        // if (modalOverlay && target === modalOverlay) {
        //     e.preventDefault();
        //     closeModal();
        // }
    });
});

function responseToObject(response) {
  var clientExtensionResults = {};
  try {
    clientExtensionResults = response.getClientExtensionResults();
  } catch (e) {
    console.error('getClientExtensionResults failed', e);
  }

  if (response.response.attestationObject) {
    return {
      type: response.type,
      id: response.id,
      response: {
        attestationObject: fromByteArrayCustom(response.response.attestationObject),
        clientDataJSON: fromByteArrayCustom(response.response.clientDataJSON),
      },
      clientExtensionResults,
    };
  } else {
    return {
      type: response.type,
      id: response.id,
      response: {
        authenticatorData: fromByteArrayCustom(response.response.authenticatorData),
        clientDataJSON: fromByteArrayCustom(response.response.clientDataJSON),
        signature: fromByteArrayCustom(response.response.signature),
        userHandle: response.response.userHandle && fromByteArrayCustom(response.response.userHandle),
      },
      clientExtensionResults,
    };
  }
} 

function decodePublicKeyCredentialRequestOptions(request) {
    const allowCredentials = request.allowCredentials && request.allowCredentials.map(credential => extend(
      credential, {
      id: toByteArrayCustom(credential.id),
    }));

    const publicKeyCredentialRequestOptions = extend(
      request, {
      allowCredentials,
      challenge: toByteArrayCustom(request.challenge),
    });
    publicKeyCredentialRequestOptions.authenticatorSelection = {"userVerification": "required"};
    return publicKeyCredentialRequestOptions;
  }

function getAssertion(request) {
    console.log('Get assertion', request);
    return navigator.credentials.get({
      publicKey: decodePublicKeyCredentialRequestOptions(request),
    });
  }

function isDeviceBinded(){
    let userId = window.localStorage.getItem("anonbiometricsu");
    let anonbiometricsd = window.localStorage.getItem("anonbiometricsd");
    let openFlag = window.localStorage.getItem("anonbiometricso");
    let binded = false;
    if(openFlag){
        if(userId) {
            $.ajax(contextPath + "/startAssertion", {
                data: JSON.stringify({"userId": userId, "id": anonbiometricsd}),
                cache: false,
                dataType: "json",
                type: "POST",
                contentType: "application/json;charset=utf-8",
                async:false,
                success: function (resp) {
                    if (!resp.result) {
                        // 服务端没有该设备绑定fido的信息
                        binded = false;
                    } else {
                        binded = true;
                    }
                }
            });
        }
    }
    return binded;
}

/**
 * 开始fido引导绑定
 */
function startFidoGuideBind() {
    $("#fido_guide_tip_box_id").show();
    // $.ajax(contextPath + "/startGuideBind", {
    //     data: {},
    //     cache: false,
    //     dataType: "json",
    //     type: "POST",
    //     contentType:"application/json;charset=utf-8",
    //     success: function (resp) {
    //         if (resp.code === "0" && resp.data && resp.data.request) {
    //             var request = resp.data.request.publicKeyCredentialCreationOptions
    //             navigator.credentials.create({
    //                 publicKey: decodePublicKeyCredentialCreationOptions(request)
    //             }).then(response => responseToObject(response))
    //             .then(response => showDynamicBindForm(response,resp.data.request))
    //         } else {
    //             $("#showFidoErrorTipSpan").text(resp.message);
    //             $("#showFidoErrorTip").show();
    //         }
    //     }
    // })
}

/**
 * 显示动态绑定表单
 */
function showDynamicBindForm(response,request) {
    var body = {
        requestId: request.requestId,
        credential: response,
        sessionToken: request.sessionToken || null,
    };
    $("#responseJson-fido").val(JSON.stringify(body));
    $("#serviceParam").val(getUrlParam("service"))
    // 记录本次登录方式 gorgeous
    window.localStorage.setItem("lastlogintype", "fidoLogin");
    // 跳转绑定fido页面
    $("#toBindFormId").submit();
}

/**
 * 解析URL参数，获取指定名称的参数值
 * @param {String} name 要获取的参数名
 * @param {String} [url] 可选，指定要解析的URL，默认取当前页面的URL
 * @returns {String} 参数值（无则返回空字符串）
 */
function getUrlParam(name, url) {
    // 1. 确定要解析的URL，默认用当前页面的URL
    const targetUrl = url || window.location.href;
    // 2. 提取URL中的查询参数部分（?后面的内容），并去掉#及后面的哈希值
    const searchStr = targetUrl.split('#')[0].split('?')[1] || '';
    // 3. 正则匹配参数（处理参数编码、大小写等问题）
    const reg = new RegExp(`(^|&)${name}=([^&]*)(&|$)`, 'i');
    const matchResult = searchStr.match(reg);
    // 4. 解码并返回结果（处理中文/特殊字符编码）
    if (matchResult != null) {
        return decodeURIComponent(matchResult[2]);
    }
    // 无匹配参数时返回空字符串
    return '';
}

function decodePublicKeyCredentialCreationOptions(request) {
    const excludeCredentials = request.excludeCredentials.map(credential =>
        this.extend(credential, {
            id: this.toByteArrayCustom(credential.id)
        })
    );

    const publicKeyCredentialCreationOptions = this.extend(request, {
        attestation: "direct",
        user: this.extend(request.user, {
            id: this.toByteArrayCustom(request.user.id)
        }),
        challenge: this.toByteArrayCustom(request.challenge),
        excludeCredentials
    });
    return publicKeyCredentialCreationOptions;
}

function startAssertion(loginFormId){
	var value = getCookie("org.springframework.web.servlet.i18n.CookieLocaleResolver.LOCALE")
	var userId = window.localStorage.getItem("anonbiometricsu");
	var anonbiometricsd = window.localStorage.getItem("anonbiometricsd");
	var openFlag = window.localStorage.getItem("anonbiometricso");
	if(openFlag){
		if(userId){
			$.ajax(contextPath + "/startAssertion", {
		        data: JSON.stringify({"userId": userId,"id": anonbiometricsd}),
		        cache: false,
		        dataType: "json",
		        type: "POST",
		        contentType:"application/json;charset=utf-8",
		        success: function (resp) {
		        	if(resp.result && resp.result.request){
		        		var data = resp.result;
		        		var request = data.request.publicKeyCredentialRequestOptions;
		                getAssertion(request).then(response => responseToObject(response)).then(response => finishAssertion(response,data.request,loginFormId)).catch((err)=>{
		                		if("en" === value){
		            				$("#showFidoErrorTipSpan").text("failed to login");
		            			}else{
		            				$("#showFidoErrorTipSpan").text("登录失败");
		            			}
		            			$("#showFidoErrorTip").show();
		            			return new Promise((resolve, reject) => reject(err));
		                		});
		        	}else{
		        		$("#showFidoErrorTipSpan").text(resp.message);
		    			$("#showFidoErrorTip").show();
		        	}
		        }
		    });
		}else{
			if("en" === value){
				$("#showFidoErrorTipSpan").text("failed to login");
			}else{
				$("#showFidoErrorTipSpan").text("无法登录");
			}
			$("#showFidoErrorTip").show();
		}
	}else{
		if("en" === value){
			$("#showFidoErrorTipSpan").text("This feature is not turned on");
		}else{
			$("#showFidoErrorTipSpan").text("未开启此功能");
		}
		$("#showFidoErrorTip").show();
	}
}

function finishAssertion(response,request,loginFormId){
	var body = {
	    requestId: request.requestId,
	    credential: response,
	    sessionToken: request.sessionToken || null,
	  };
	$("#username-fido").val(window.localStorage.getItem("anonbiometricsu"));
	$("#responseJson-fido").val(JSON.stringify(body));
    // 记录本次登录方式 gorgeous
    window.localStorage.setItem("lastlogintype", "fidoLogin");
    if($(".login-main "+loginFormId).length > 0){
        $(".login-main "+loginFormId).submit()
    }else if($(loginFormId).length > 0){
        $(loginFormId).submit()
    }else{
        $("#loginFromId").submit();
    }
}
function extend(obj, more) {
    return Object.assign({}, obj, more);
  }

var lookup = []
var revLookup = []
var Arr = typeof Uint8Array !== 'undefined' ? Uint8Array : Array

var code = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
for (var i = 0, len = code.length; i < len; ++i) {
  lookup[i] = code[i]
  revLookup[code.charCodeAt(i)] = i
}

// Support decoding URL-safe base64 strings, as Node.js does.
revLookup['-'.charCodeAt(0)] = 62
revLookup['_'.charCodeAt(0)] = 63

function getLens (b64) {
  var len = b64.length

  if (len % 4 > 0) {
    throw new Error('Invalid string. Length must be a multiple of 4')
  }

  // Trim off extra bytes after placeholder bytes are found
  var validLen = b64.indexOf('=')
  if (validLen === -1) validLen = len

  var placeHoldersLen = validLen === len
    ? 0
    : 4 - (validLen % 4)

  return [validLen, placeHoldersLen]
}

// base64 is 4/3 + up to two characters of the original data
function byteLength (b64) {
  var lens = getLens(b64)
  var validLen = lens[0]
  var placeHoldersLen = lens[1]
  return ((validLen + placeHoldersLen) * 3 / 4) - placeHoldersLen
}

function _byteLength (b64, validLen, placeHoldersLen) {
  return ((validLen + placeHoldersLen) * 3 / 4) - placeHoldersLen
}

function toByteArray (b64) {
  var tmp
  var lens = getLens(b64)
  var validLen = lens[0]
  var placeHoldersLen = lens[1]

  var arr = new Arr(_byteLength(b64, validLen, placeHoldersLen))

  var curByte = 0

  // if there are placeholders, only get up to the last complete 4 chars
  var len = placeHoldersLen > 0
    ? validLen - 4
    : validLen

  var i
  for (i = 0; i < len; i += 4) {
    tmp =
      (revLookup[b64.charCodeAt(i)] << 18) |
      (revLookup[b64.charCodeAt(i + 1)] << 12) |
      (revLookup[b64.charCodeAt(i + 2)] << 6) |
      revLookup[b64.charCodeAt(i + 3)]
    arr[curByte++] = (tmp >> 16) & 0xFF
    arr[curByte++] = (tmp >> 8) & 0xFF
    arr[curByte++] = tmp & 0xFF
  }

  if (placeHoldersLen === 2) {
    tmp =
      (revLookup[b64.charCodeAt(i)] << 2) |
      (revLookup[b64.charCodeAt(i + 1)] >> 4)
    arr[curByte++] = tmp & 0xFF
  }

  if (placeHoldersLen === 1) {
    tmp =
      (revLookup[b64.charCodeAt(i)] << 10) |
      (revLookup[b64.charCodeAt(i + 1)] << 4) |
      (revLookup[b64.charCodeAt(i + 2)] >> 2)
    arr[curByte++] = (tmp >> 8) & 0xFF
    arr[curByte++] = tmp & 0xFF
  }

  return arr
}

function tripletToBase64 (num) {
  return lookup[num >> 18 & 0x3F] +
    lookup[num >> 12 & 0x3F] +
    lookup[num >> 6 & 0x3F] +
    lookup[num & 0x3F]
}

function encodeChunk (uint8, start, end) {
  var tmp
  var output = []
  for (var i = start; i < end; i += 3) {
    tmp =
      ((uint8[i] << 16) & 0xFF0000) +
      ((uint8[i + 1] << 8) & 0xFF00) +
      (uint8[i + 2] & 0xFF)
    output.push(tripletToBase64(tmp))
  }
  return output.join('')
}

function fromByteArray (uint8) {
  var tmp
  var len = uint8.length
  var extraBytes = len % 3 // if we have 1 byte left, pad 2 bytes
  var parts = []
  var maxChunkLength = 16383 // must be multiple of 3

  // go through the array every three bytes, we'll deal with trailing stuff later
  for (var i = 0, len2 = len - extraBytes; i < len2; i += maxChunkLength) {
    parts.push(encodeChunk(
      uint8, i, (i + maxChunkLength) > len2 ? len2 : (i + maxChunkLength)
    ))
  }

  // pad the end with zeros, but make sure to not forget the extra bytes
  if (extraBytes === 1) {
    tmp = uint8[len - 1]
    parts.push(
      lookup[tmp >> 2] +
      lookup[(tmp << 4) & 0x3F] +
      '=='
    )
  } else if (extraBytes === 2) {
    tmp = (uint8[len - 2] << 8) + uint8[len - 1]
    parts.push(
      lookup[tmp >> 10] +
      lookup[(tmp >> 4) & 0x3F] +
      lookup[(tmp << 2) & 0x3F] +
      '='
    )
  }

  return parts.join('')
}

function extend(obj, more) {
    return Object.assign({}, obj, more);
}

function ensureUint8Array(arg) {
    if (arg instanceof ArrayBuffer) {
      return new Uint8Array(arg);
    } else {
      return arg;
    }
  }

  function base64UrlToMime(code) {
    return code.replace(/-/g, '+').replace(/_/g, '/') + '===='.substring(0, (4 - (code.length % 4)) % 4);
  }

  function mimeBase64ToUrl(code) {
    return code.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  }

  function fromByteArrayCustom(bytes) {
    return mimeBase64ToUrl(fromByteArray(ensureUint8Array(bytes)));
  }

  function toByteArrayCustom(code) {
    return toByteArray(base64UrlToMime(code));
  }

(function () {
    var cookieLocale = setCookieLocale();
    setLanguage(cookieLocale);
    changeLanguage();
})();

function changeLanguage(){
    if(!document.getElementById("language")){
        return;
    }
    var value = document.getElementById("language").value;
    var cookieLocale = getCookie("org.springframework.web.servlet.i18n.CookieLocaleResolver.LOCALE");
    if(value && cookieLocale && value != cookieLocale){
        setCookie("org.springframework.web.servlet.i18n.CookieLocaleResolver.LOCALE",value);
        window.location.reload();
    }
}

function setCookie(_3a,_3b){
    var protocol = window.location.protocol;
    if (protocol == 'https:') {
        document.cookie=_3a+"="+escape(_3b)+";path=/"+";secure;SameSite=None;expires="+(new Date(2099,12,31)).toGMTString();
    }else {
        document.cookie=_3a+"="+escape(_3b)+";path=/"+";expires="+(new Date(2099,12,31)).toGMTString();
    }
}

function getCookie(cookie_name) {
    var allcookies = document.cookie;
    var cookie_pos = allcookies.indexOf(cookie_name);
    if (cookie_pos != -1) {
        cookie_pos += cookie_name.length + 1;
        var cookie_end = allcookies.indexOf(";", cookie_pos);
        if (cookie_end == -1) {
            cookie_end = allcookies.length;
        }
        var value = unescape(allcookies.substring(cookie_pos, cookie_end));
    }
    return value;
}

function setLanguage(cookieLocale){
    if(!document.getElementById("language")){
        return;
    }
    $.ajax({
        type: "POST",
        url: contextPath+"/common/getLanguageTypes.htl",
        dataType: "json",
        data: {},
        async: false,
        success: function (data) {
            data.languageTypeList.forEach(function (type) {
                $("#language").append("<option value='"+type.languageKey+"'>"+type.languageName+"</option>");
            });
            $("#language").find("option[value='"+cookieLocale+"']").attr("selected",true);
        }
    });
}
//在浏览器cookie设置语言
//1、先去浏览器语言
//2、再取cookie设置的语言，如果有值就覆盖浏览器语言
//3、再取用户自己设置的语言，如果有值就覆盖cookie中的语言且设置到cookie里
function setCookieLocale(){
    var lang = "";
    var type = navigator.appName;
    if (type == "Netscape"){
        lang = navigator.language;//获取浏览器配置语言，支持非IE浏览器
    }else{
        lang = navigator.userLanguage;//获取浏览器配置语言，支持IE5+ == navigator.systemLanguage
    }
    var langType = lang.substr(0, 2);//获取浏览器配置语言前两位
    if (langType == "zh"){
        langType = "zh_CN";
    }
    var cookieLocale = getCookie("org.springframework.web.servlet.i18n.CookieLocaleResolver.LOCALE");
    if (window.location.hash) {
        var url = window.location.href;
        url = url.substr(0,url.indexOf("#")) + encodeURIComponent(window.location.hash);
        window.location.href = url;
    }
    if (typeof(cookieLocale) == "undefined" ){
        setCookie("org.springframework.web.servlet.i18n.CookieLocaleResolver.LOCALE", langType);
        var protocol = window.location.protocol;
        //这个地方需要再写入sessionstore中添加reload保护，确保只重载一次
        var languageLocale = sessionStorage.getItem("languageLocale");
        if (protocol == 'https:' && (!languageLocale || languageLocale=="")) {
            sessionStorage.setItem("languageLocale", langType);
            window.location.reload();
        }
    }else{
        langType = cookieLocale;
    }
    return langType;
}
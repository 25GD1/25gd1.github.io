(function () {
    var value = getCookie("org.springframework.web.servlet.i18n.CookieLocaleResolver.LOCALE");
    if (value.indexOf("en") != -1){
        $(".eng_btn").addClass('active');
    }else if(value.indexOf("zh_CN") != -1) {
        $(".cn_btn").addClass('active');
    }
    $(".eng_btn").click(function() {
        value = "en";
        setCookie("org.springframework.web.servlet.i18n.CookieLocaleResolver.LOCALE",value);
        window.location.reload();
    })
    $(".cn_btn").click(function() {
        value = "zh_CN";
        setCookie("org.springframework.web.servlet.i18n.CookieLocaleResolver.LOCALE",value);
        window.location.reload();
    })
})();
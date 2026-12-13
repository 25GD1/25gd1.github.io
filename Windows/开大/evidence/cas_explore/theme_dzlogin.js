
var a = false  //企业微信
var b = true //微信
var c = true //今日校园
$(function () {
    if(service && service != ''){
        $("#iframe").attr("src", $("#iframe").attr("src") + "&success=" + encodeURIComponent(service));
    }
    $('#iframe').hide()
    $('.iframediv').hide()
    showQrLogin()
    var num = 1;
    setInterval(function () {
        num++;
        if (num > 5) {
            num = 1;
        }
        $(".mainbg").eq(num - 1).addClass('active1').siblings().removeClass('active1');
    }, 10000)
    $("#goleft").click(function () {
        num--;
        if (num < 1) {
            num = 5;
        }
        $(".mainbg").eq(num - 1).addClass('active1').siblings().removeClass('active1');
    })
    $("#goright").click(function () {
        num++;
        if (num > 5) {
            num = 1;
        }
        $(".mainbg").eq(num - 1).addClass('active1').siblings().removeClass('active1');
    })

    clickfunction()
    tetx()

    $(".qywx").click(function () {
        $('#qywx').attr("src", "/authserver/customThemeb/static/dzimages/qywx1.png")
    })
    $("#showimg").click(function () {
        var a = 'https://authserver.fjou.edu.cn/qiyeweixin.png?v='+ new Date().getTime()
        $('#qyimgs').attr("src", a)
        $('.cover').show()
    })
    $(".cover").click(function () {
        var a = ''+ new Date().getTime()
        $('#qyimgs').attr("src", a)
        $('.cover').hide()
        $('#qywx').attr("src", "/authserver/customThemeb/static/dzimages/qywx1.png")
    })


})

//二维码登录
function showQrLogin() {
    QR_LOGIN_ENABLED = 1;
    // $(".tabHead").find("span").removeClass("selected_underline");
    // $("#qrLoginSpan").addClass("selected_underline");
    //$(".login-pc").hide();
    $(".login-qrcode").show();
    //调用qrcode.js方法获取二维码
    getQrCode();
    //window.history.replaceState(null, null, "?type=qrLogin")
}
function clickfunction() {
    
    //企业微信点击
    $(".qywx").click(function () {
        $(".qywx").unbind('mouseover');
        $(".qywx").unbind('mouseout');
        a = false
        b = true
        c = true
        tetx()
        $('.jrxysm').show()
        $('#iframe').hide()
		$('.iframediv').hide()
        $('.tipstitle').text('企业微信扫码')
        $('.qywxsm').show()
        $('#triangle-up').show()
        $('.wxhover').hide()
        $('.jrxyhover').hide()
        $('#qywx').attr("src", "/authserver/customThemeb/static/dzimages/qywx1.png")
        $("#sm").attr("src", "/authserver/customThemeb/static/dzimages/sm.png")
        $("#wx").attr("src", "/authserver/customThemeb/static/dzimages/wx.png")
    })
    //微信点击
    $(".wx").click(function () {
        
            
        $(".wx").unbind('mouseover');
        $(".wx").unbind('mouseout');
        a = true
        b = false
        c = true
        tetx()
        $('#iframe').show()
        $('.iframediv').show()
        $('.jrxysm').hide()
        $('.qywxsm').hide()
        $('#triangle-up').hide()
        $('.wxhover').hide()
        $('.jrxyhover').hide()
        $('.tipstitle').text('微信扫码')
        $('#qywx').attr("src", "/authserver/customThemeb/static/dzimages/qywx.png")
        $("#wx").attr("src", "/authserver/customThemeb/static/dzimages/wx1.png")
        $("#sm").attr("src", "/authserver/customThemeb/static/dzimages/sm.png")
    })
    //今日校园点击
    $(".sm").click(function () {
        $(".sm").unbind('mouseover');
        $(".sm").unbind('mouseout');
        a = true
        b = true
        c = false
        tetx()
        $('.jrxysm').show()
		$('.iframediv').hide()
        $('#iframe').hide()
        $('.qywxsm').hide()
        $('#triangle-up').hide()
        $('.wxhover').hide()
        $('.jrxyhover').hide()
        $('.tipstitle').text('今日校园扫码')
        $('#qywx').attr("src", "/authserver/customThemeb/static/dzimages/qywx.png")
        $("#sm").attr("src", "/authserver/customThemeb/static/dzimages/sm1.png")
        $("#wx").attr("src", "/authserver/customThemeb/static/dzimages/wx.png")
    })
}
function tetx() {
    if (a) {
        $(".qywx").mouseover(function () {
            $('.qywxsm').show()
            $('#triangle-up').show()
            $('#qywx').attr("src", "/authserver/customThemeb/static/dzimages/qywx1.png")
        }).mouseout(function () {
            $('.qywxsm').hide()
            $('#triangle-up').hide()
            $('#qywx').attr("src", "/authserver/customThemeb/static/dzimages/qywx.png")
        })
    }
    if (b) {
        $(".wx").mouseover(function () {
            $('.wxhover').show()
            $("#wx").attr("src", "/authserver/customThemeb/static/dzimages/wx1.png")
        }).mouseout(function () {
            $('.wxhover').hide()
            $("#wx").attr("src", "/authserver/customThemeb/static/dzimages/wx.png")
        })
    }
    if (c) {
        $(".sm").mouseover(function () {
            $('.jrxyhover').show()
            $("#sm").attr("src", "/authserver/customThemeb/static/dzimages/sm1.png")
        }).mouseout(function () {
            $('.jrxyhover').hide()
            $("#sm").attr("src", "/authserver/customThemeb/static/dzimages/sm.png")
        })
    }

}

//闭眼睁眼
function initPassword(doc) {
    if ($(doc).hasClass('icon-eye-close')) {
        $(doc).removeClass('icon-eye-close').addClass('icon-eye-open');
        $(doc).parent().find("input").attr('type', 'text');
    } else {
        $(doc).removeClass('icon-eye-open').addClass('icon-eye-close');
        $(doc).parent().find("input").attr('type', 'password');
    }

}

//选择学校、机构
function initSelectList(selectid,selectvalue) {
    $(".to-select-list").on('focus', function () {
        $(this).parent().find('.filter-list').fadeIn();
    })
    $('.filter-list').on('click', 'li', function () {
        var opt = $(this).text();
        var optVal = $(this).attr("value");
        $(this).siblings().removeClass('current');
        $(this).addClass('current');
        $(this).parents('.lg-item').find('.to-select-list').val(opt);
        $('.filter-list').fadeOut();

        if($(this).parents('.lg-item').attr("type")==0){
            $("#"+selectid).text(opt);
            $("#"+selectvalue).val(optVal);
        }else{
            console.log(2)
        }

    });
    $(document).click(function (e) {
        var $target = $(e.target);
        $('.filter-list').hide();
    });
    $('.item-select').click(function (event) {
        event.stopPropagation();
    });
}





//选择学校、机构
function initSelectList(selectid,selectvalue,funname) {
    $(".to-select-list").on('focus', function () {
        $(this).parent().find('.filter-list').fadeIn();
    })
    $('.filter-list').on('click', 'li', function () {
        var opt = $(this).text();
        var optVal = $(this).attr("value");
        $(this).siblings().removeClass('current');
        $(this).addClass('current');
        $(this).parents('.lg-item').find('.to-select-list').val(opt);
        $('.filter-list').fadeOut();

        if($(this).parents('.lg-item').attr("type")==0){
            $("#"+selectid).text(opt);
            $("#"+selectvalue).val(optVal);
            var  func=eval(funname);
            new func(optVal);
        }else{
            console.log(2)
        }

    });
    $(document).click(function (e) {
        var $target = $(e.target);
        $('.filter-list').hide();
    });
    $('.item-select').click(function (event) {
        event.stopPropagation();
    });
}




function initSelectList2(obj) {
    $(obj).on('focus', function () {
        $(this).parent().find('.filter-list').fadeIn();
    })
    $('.filter-list').on('click', 'li', function () {
        var opt = $(this).text();
        var optVal = $(this).attr("value");
        $(this).siblings().removeClass('current');
        $(this).addClass('current');
        $(this).parents('div').find('.to-select-list').val(opt);
        $(this).parents('div').find('.to-select-list').attr("value",optVal);
        $('.filter-list').fadeOut()
        if (selectid) {
            $("#"+selectid).text(opt);
        }
    });
    $(document).click(function (e) {
        var $target = $(e.target);
        $('.filter-list').hide();
    });
    $('.item-select').click(function (event) {
        event.stopPropagation();
    });
}



//选择区号
function showTelList(html) {
    $(html).parent().find('.filter-list').fadeIn();
    $(html).addClass('icon-up');
}

function initTelList() {
    $('.filter-list').on('click', 'li', function () {
        var opt = $(this).data('id');
        $(this).siblings().removeClass('current');
        $(this).addClass('current');
        $(this).parents('div').find('.to-select-list').text('+' + opt);
        $('.filter-list').fadeOut()
        $(this).parents('div').find('.to-select-list').removeClass('icon-up')
    });
    $(document).click(function (e) {
        var $target = $(e.target);
        $('.filter-list').hide();
        $('.to-select-list').removeClass('icon-up')
    });
    $('.item-select').click(function (event) {
        event.stopPropagation();
    });
}

//tab切换
function initTab(parent, changeBack, x) {
    var _index = x || 1;
    $(parent).find('.tab-head .tab-t').removeClass('current');
    $(parent).find('.tab-head .tab-t').eq(_index - 1).addClass('current');
    $(parent).find('.tab-list').hide();
    $(parent).find('.tab-list').eq(_index - 1).show();

    $(parent).on('click', '.tab-head .tab-t', function () {
        $(this).siblings().removeClass('current');
        $(this).addClass('current');
        $(parent).find('.tab-list').hide();
        var index = $(this).index();
        $(parent).find('.tab-list').eq(index).show();
        if (changeBack) {
            changeBack();
        }
    })

}
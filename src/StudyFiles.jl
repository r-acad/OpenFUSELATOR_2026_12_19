module StudyFiles

using HTTP
using JSON

# The browser normally handles Save As itself. Browsers without the file
# system picker still need a user-selected destination on the local desktop.
const choosing = ReentrantLock()

@static if Sys.iswindows()
    # comdlg32 OPENFILENAMEW. Keep the UTF-16 buffers rooted for the call.
    struct OpenFileName
        size::UInt32
        owner::Ptr{Cvoid}
        instance::Ptr{Cvoid}
        filter::Ptr{UInt16}
        custom::Ptr{UInt16}
        maxcustom::UInt32
        index::UInt32
        file::Ptr{UInt16}
        capacity::UInt32
        filetitle::Ptr{UInt16}
        maxtitle::UInt32
        initialdir::Ptr{UInt16}
        title::Ptr{UInt16}
        flags::UInt32
        offset::UInt16
        extension::UInt16
        default_ext::Ptr{UInt16}
        param::Int
        hook::Ptr{Cvoid}
        template::Ptr{UInt16}
        reserved::Ptr{Cvoid}
        count::UInt32
        extra::UInt32
    end
    function destination(name)
        buf=zeros(UInt16,32768)
        copyto!(buf,transcode(UInt16,name))
        types=transcode(UInt16,"Fuselator study (*.json)\0*.json\0\0")
        title=transcode(UInt16,"Save Fuselator study\0")
        ext=transcode(UInt16,"json\0")
        GC.@preserve buf types title ext begin
            # Explorer, no read-only return, existing directory, unchanged
            # current directory, hidden read-only box, overwrite prompt.
            opts=Ref(OpenFileName(sizeof(OpenFileName),C_NULL,C_NULL,pointer(types),
                C_NULL,0,1,pointer(buf),length(buf),C_NULL,0,C_NULL,pointer(title),
                0x0008880e,0,0,pointer(ext),0,C_NULL,C_NULL,C_NULL,0,0))
            ok=ccall((:GetSaveFileNameW,"comdlg32.dll"),stdcall,Cint,(Ref{OpenFileName},),opts)
            if ok==0
                code=ccall((:CommDlgExtendedError,"comdlg32.dll"),stdcall,UInt32,())
                return code==0 ? nothing : missing
            end
        end
        transcode(String,buf[1:findfirst(iszero,buf)-1])
    end
else
    function destination(name)
        if Sys.isapple()
            script="on run argv\nactivate\nreturn POSIX path of (choose file name with prompt \"Save Fuselator study\" default name (item 1 of argv))\nend run"
            cmd=`/usr/bin/osascript -e $script $name`
        elseif Sys.which("zenity")!==nothing
            cmd=`zenity --file-selection --save --confirm-overwrite --title="Save Fuselator study" --filename=$name --file-filter="Fuselator | *.json"`
        elseif Sys.which("kdialog")!==nothing
            cmd=`kdialog --title "Save Fuselator study" --getsavefilename $name "*.json|Fuselator study"`
        else
            return missing
        end
        io=IOBuffer()
        result=run(pipeline(ignorestatus(cmd),stdout=io,stderr=devnull))
        success(result) || return nothing
        chomp(String(take!(io)))
    end
end

function save(req;choose=destination)
    # No path is accepted over HTTP. Require a local same-origin POST and a
    # fresh user selection for each save, including overwrites.
    host=HTTP.header(req,"Host")
    if !occursin(r"^127\.0\.0\.1:\d+$",host) || HTTP.header(req,"Origin")!="http://"*host
        return HTTP.Response(403)
    end
    HTTP.header(req,"Content-Type")=="application/json" || return HTTP.Response(415)
    length(req.body)<=256*1024^2 || return HTTP.Response(413)
    trylock(choosing) || return HTTP.Response(409)
    try
        data=JSON.parse(String(copy(req.body)))
        data isa AbstractDict && haskey(data,"name") && (haskey(data,"points") || haskey(data,"crown")) ||
            return HTTP.Response(400)
        name=strip(replace(first(string(data["name"]),52),r"[^\p{L}\p{N} _.-]"=>"_"),['.',' ','-'])
        isempty(name) && (name="Fuselator")
        target=choose(name*(haskey(data,"studio") ? ".studio.json" : ".json"))
        ismissing(target) && return HTTP.Response(501)
        target===nothing && return HTTP.Response(204)
        isabspath(target) && endswith(lowercase(target),".json") && !isdir(target) ||
            return HTTP.Response(422)
        # Write beside the selected file so a failed write preserves its contents.
        mktemp(dirname(target)) do tmp,io
            write(io,req.body)
            close(io)
            Base.Filesystem.rename(tmp,target)
        end
        HTTP.Response(200)
    catch e
        e isa InterruptException && rethrow()
        HTTP.Response(500)
    finally
        unlock(choosing)
    end
end

end

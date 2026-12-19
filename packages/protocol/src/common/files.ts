/**
 * 文件的上限。runner 交付成果、下载附件，网页上传附件、发消息，都按这里的取值；server、runner 和网页都从这里取，不各写一份。
 */

/** 单个文件（成果、附件）的大小上限，字节。 */
export const FILE_MAX_BYTES = 20 * 1024 * 1024;

/** 一条消息最多带几个附件。 */
export const ATTACHMENTS_MAX = 10;
